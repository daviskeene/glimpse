# Security model

Glimpse executes code you do not trust. This page states exactly what each backend
enforces, how, and what it does **not** cover, so you can decide where it is appropriate
to run it.

## Threat model

The attacker controls `code` and `stdin` and wants to: read or tamper with another
request's data, reach the network, exhaust CPU / memory / disk / pids, persist across
requests, or escape to the API host. Glimpse's job is to make every request a
short-lived, resource-capped, single-tenant box and to fail closed when limits are hit.

## Docker runner (reference backend)

One container per execution, created from `sandbox/Dockerfile` with these host-config
settings (`glimpse/runners/docker.py::_create_container`):

| Control | Setting | Why |
|---|---|---|
| Fresh container per run | create → run → `remove(force=True, v=True)` | nothing (files, processes, caches) survives between two requests |
| Network | `network_mode=none`, `network_disabled=True` | no egress, no DNS, no reaching the API or the daemon |
| Root filesystem | `read_only=True` | toolchains and system files cannot be modified |
| Writable space | tmpfs `/work` and `/tmp`, `size=64m`, `nosuid,nodev` (`exec` allowed: compiled binaries run from `/work`) | bounded disk, no persistent state, nothing touches the host fs |
| Memory | `mem_limit` = `memswap_limit` = 512 MiB | OOM-kill instead of swapping the host |
| CPU | `nano_cpus` (1.0 CPU) | a spinning loop cannot starve other sandboxes |
| Processes | `pids_limit=128` | fork bombs hit the limit inside the sandbox |
| Capabilities | `cap_drop=["ALL"]` (`CapEff` is `0`) | no mounts, no raw sockets, no ptrace, no chown tricks |
| Privilege escalation | `security_opt=["no-new-privileges:true"]` | setuid binaries cannot elevate |
| User | `user=sandbox` (uid 1000), `HOME=/work` | not root inside the container |
| Init | `init=True` (tini) | zombies and orphans are reaped |
| ulimits | `nofile=1024`, `core=0`, `fsize` = tmpfs size | no core dumps, no fd exhaustion, no giant files |
| Time | `glimpse-run` supervisor: SIGKILL of the program's process group at the deadline **and** when the main process exits (no lingering children) + watchdog kill 2 s later + async backstop | a wedged process, or one that leaves daemons behind, can never hold a slot |
| Output | 64 KiB per stream, hard kill after 4× that | a flood cannot exhaust API memory or the daemon |
| Input | 64 KiB code, 64 KiB stdin, 1–30 s timeout | bounded work per request |
| Concurrency | `sandbox_max_concurrency`, `503 + Retry-After` beyond it | back-pressure instead of queueing forever |
| Kernel isolation (optional) | `GLIMPSE_SANDBOX_RUNTIME=runsc` runs every sandbox under [gVisor](https://gvisor.dev) | system calls are served by gVisor's user-space kernel instead of the host kernel, so a host kernel bug is much harder to reach |
| Seccomp / AppArmor | Docker defaults | the default seccomp profile blocks ~40 syscalls; a custom profile is not applied |
| Image contents | toolchains only; no app code, config or secrets; built from `sandbox/` with its own context | there is nothing worth exfiltrating inside |
| Leak sweeping | containers labelled `glimpse.sandbox=1`; swept on start/stop | a crashed API cannot leave sandboxes running |

`tests/test_docker.py` exercises each of these (memory bomb, fork bomb, network,
filesystem, capabilities, timeouts, output floods, concurrency, leak check).

### Running sandboxes under gVisor

With the default runtime the sandbox's system calls go straight to the host kernel. gVisor's
`runsc` runtime puts a user-space kernel in between: the code talks to gVisor, and gVisor
makes a much smaller set of calls to the host. Every other control in the table above still
applies.

1. Install `runsc` on the Docker host and register it with the daemon, following
   [gVisor's Docker guide](https://gvisor.dev/docs/user_guide/install/). On Debian or Ubuntu
   that ends with `sudo runsc install && sudo systemctl restart docker`.
2. Set `GLIMPSE_SANDBOX_RUNTIME=runsc` and restart Glimpse. It refuses to start if the
   daemon does not list that runtime, and `GET /health` reports the runtime in use.

gVisor needs Linux on the Docker host; Docker Desktop on macOS and Windows does not offer
it. Expect sandboxes to start more slowly and file-heavy work such as compiling to take
longer, so measure with your own workload before enabling it on a busy instance. The same
setting accepts any other runtime the daemon knows, for example Kata Containers.

### What the Docker runner does *not* protect against

- **Kernel exploits, with the default runtime.** Containers started by `runc` share the
  host kernel, so a container escape via a kernel bug is out of scope. If your threat model
  includes it, set `GLIMPSE_SANDBOX_RUNTIME=runsc` (see below) or use the Lambda backend.
- **The Docker socket.** With `GLIMPSE_RUNNER=docker` the API process talks to the daemon,
  which is root-equivalent on the host. Anyone who can execute code *in the API process*
  (not in a sandbox) owns the host. Keep the API image minimal and do not expose the socket
  further.
- **Side channels** (timing, CPU cache) between concurrently running sandboxes.
- **Denial of wallet.** Rate limiting is per API process and per client IP; in a
  multi-replica deployment put a real limiter in front, and require API keys
  (`GLIMPSE_API_KEYS`) for anything but a public demo.
- **Toolchain bugs.** Compilers run as the sandbox user with the same limits as user code,
  but a compiler is a large attack surface.

## Lambda runner

The Lambda micro-VM (Firecracker) is the isolation boundary, which is stronger than a
container against kernel exploits. Inside it:

- each invocation gets a fresh `mkdtemp` under `/tmp` that is removed afterwards;
- compile and run each have a hard `SIGKILL` timeout applied to the whole process group;
- output is capped (floods are killed); the child's environment is reduced to `PATH`,
  locale and toolchain variables — the function's AWS credentials are not *passed* to it
  (but see the first caveat below).

Caveats — read these before treating the Lambda backend as multi-tenant-safe:

- **User code shares a uid with the Lambda runtime process.** It can read the runtime's
  `/proc/<pid>/environ` — which contains the function's **AWS role credentials** — and can
  reach the runtime API (`$AWS_LAMBDA_RUNTIME_API`). Scrubbing the child's environment
  (which Glimpse does) does not close either channel.
- **Warm instances are reused.** `/tmp` persists between invocations, and a process that
  escapes the group kill (e.g. via `setsid()` double-fork) survives into later requests in
  the same instance, where it could observe or answer other users' invocations through the
  runtime API.
- **Egress is whatever the function's configuration allows.** With default networking, the
  role credentials above are exfiltratable.

Consequently: use the Lambda backend for semi-trusted callers, or attach the function to a
VPC subnet with **no egress** and an execution role with **no permissions beyond logging**,
and accept that same-instance cross-contamination is possible. The Docker runner is the
reference isolation story. Memory and CPU are set on the function (2048 MB is a
comfortable default; Kotlin needs ≥ 1024 MB).

## `unsafe-local` runner

No isolation at all: code runs as the API's user on the API's machine, with only the
timeout and output caps. It exists so the test suite and quick experiments do not need
Docker. Never expose it.

## Deployment recommendations

- Run the API behind TLS and set `GLIMPSE_API_KEYS` unless it is intentionally public.
- Set `GLIMPSE_CORS_ORIGINS` to your front-end origin instead of `*`.
- Put the API on a dedicated host/VM; do not co-locate it with anything sensitive when using
  the Docker runner.
- Keep the sandbox image rebuilt regularly to pick up toolchain and base-image fixes.

## Reporting

Please report security issues privately to the maintainer (see the GitHub profile) rather
than opening a public issue.
