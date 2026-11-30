import { useState } from "react";
import { useLanguages } from "@glimpse-run/react";
import { cn } from "@/lib/utils";
import { API_URL } from "@/lib/api";
import { LANGUAGES } from "@/lib/languages";
import { describeLimits, useHealth } from "@/lib/health";
import CodeBlock from "@/components/CodeBlock";
import Tab from "@/components/Tab";

const SECTIONS = [
  ["overview", "Overview"],
  ["quickstart", "Quick start"],
  ["execute", "POST /v1/execute"],
  ["errors", "Errors"],
  ["languages", "Languages"],
  ["limits", "Limits"],
  ["security", "Security model"],
  ["self-host", "Self-hosting"],
] as const;

const snippets = {
  curl: `curl -s ${API_URL}/v1/execute \\
  -H 'content-type: application/json' \\
  -d '{"language": "python", "code": "print(input()[::-1])", "stdin": "glimpse"}'`,
  python: `# pip install "glimpse @ git+https://github.com/daviskeene/glimpse"
from glimpse.client import GlimpseClient

with GlimpseClient("${API_URL}") as client:
    result = client.execute("python", "print(input()[::-1])", stdin="glimpse")
    print(result.stdout)        # "espmilg\\n"
    print(result.exit_code)     # 0`,
  javascript: `const res = await fetch("${API_URL}/v1/execute", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ language: "python", code: "print(input()[::-1])", stdin: "glimpse" }),
});
const result = await res.json();
console.log(result.stdout, result.exit_code);`,
  cli: `# from a checkout: uv sync
uv run glimpse run hello.go --url ${API_URL}
uv run glimpse run --lang py - < script.py
uv run glimpse languages`,
};

const TAB_LABELS: Record<keyof typeof snippets, string> = {
  curl: "curl",
  python: "Python",
  javascript: "JavaScript",
  cli: "CLI",
};

const response = `{
  "language": "python",
  "phase": "run",
  "exit_code": 0,
  "timed_out": false,
  "stdout": "espmilg\\n",
  "stderr": "",
  "duration_ms": 38,
  "truncated": false,
  "compile_stderr": ""
}`;

const compileError = `{
  "language": "c",
  "phase": "compile",
  "exit_code": 1,
  "timed_out": false,
  "stdout": "",
  "stderr": "/work/main.c:1:10: error: expected declaration specifiers ...",
  "duration_ms": 21,
  "truncated": false,
  "compile_stderr": ""
}`;

const errorShape = `{
  "error": {
    "code": "rate_limited",
    "message": "rate limit exceeded (30/minute); retry in 12s"
  }
}`;

function Table({ head, rows }: { head: string[]; rows: (string | JSX.Element)[][] }) {
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-[14px] leading-[1.55]">
        <thead>
          <tr className="border-b border-line text-[13px] text-fg-3">
            {head.map((h) => (
              <th key={h} className="py-2 pr-6 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-line">
              {row.map((cell, j) => (
                <td key={j} className={cn("py-2.5 pr-6 align-top text-fg-2", j === 0 && "whitespace-nowrap font-mono text-[13px] text-fg")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-8">
      <h2 className="text-[20px] font-semibold tracking-[-0.015em]">{title}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-[1.6] text-fg-2">{children}</div>
    </section>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-sunken px-1 py-0.5 font-mono text-[13px] text-fg">{children}</code>
);

export default function Docs() {
  const [tab, setTab] = useState<keyof typeof snippets>("curl");
  const { languages: live } = useLanguages();
  const health = useHealth();
  const limits = describeLimits(health);

  const languageRows = LANGUAGES.map((l) => {
    const info = live?.find((x) => x.id === l.id);
    return [
      l.id,
      l.file,
      info?.aliases.length ? info.aliases.join(", ") : "—",
      info?.version ?? (live ? "—" : "…"),
    ];
  });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[180px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-8 lg:self-start">
        <nav aria-label="On this page" className="scrollbar-thin flex gap-x-5 gap-y-2 overflow-x-auto lg:flex-col">
          {SECTIONS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="shrink-0 text-[14px] text-fg-2 transition-colors hover:text-fg"
            >
              {label}
            </a>
          ))}
        </nav>
      </aside>

      <div className="min-w-0 max-w-3xl space-y-16">
        <header>
          <h1 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.025em] sm:text-[40px]">API reference</h1>
          <p className="mt-4 max-w-2xl text-[17px] leading-[1.6] text-fg-2">
            One endpoint runs code, one lists the languages and one reports health. A program that
            fails still returns a result, and only a failure of the service itself is an error.
            The live values on this page come from <Code>{API_URL}</Code>.
          </p>
        </header>

        <Section id="overview" title="Overview">
          <p>
            Glimpse is an HTTP service that compiles and runs a code snippet inside an isolated
            sandbox and returns what happened. It is meant for agents, playgrounds and graders that
            need to run code they did not write.
          </p>
          <Table
            head={["Endpoint", "Purpose"]}
            rows={[
              ["POST /v1/execute", "Compile (if needed) and run a snippet; returns stdout, stderr, exit code and timing."],
              ["GET /v1/languages", "Supported language ids, aliases and toolchain versions."],
              ["GET /health", "Backend status: runner type, warm pool, in-flight runs and limits."],
              ["GET /docs", "Interactive OpenAPI documentation served by the API itself."],
            ]}
          />
          <p>
            Status of this server:{" "}
            <span className="font-mono text-[13px] text-fg">
              {health.status === "ok"
                ? `${health.health.runner}, v${health.health.version}, ${limits.text}`
                : health.status === "loading"
                  ? "checking…"
                  : "unreachable"}
            </span>
          </p>
        </Section>

        <Section id="quickstart" title="Quick start">
          <div role="tablist" aria-label="Client" className="flex gap-0.5">
            {(Object.keys(snippets) as (keyof typeof snippets)[]).map((k) => (
              <Tab key={k} active={tab === k} onSelect={() => setTab(k)}>
                {TAB_LABELS[k]}
              </Tab>
            ))}
          </div>
          <CodeBlock code={snippets[tab]} />
          <p>Response:</p>
          <CodeBlock code={response} title="200 OK" />
        </Section>

        <Section id="execute" title="POST /v1/execute">
          <p>Request body (JSON; unknown fields are rejected):</p>
          <Table
            head={["Field", "Type", "Notes"]}
            rows={[
              ["language", "string", "Required. Id or alias, case-insensitive. See Languages."],
              ["code", "string", "Required, non-empty, up to 64 KiB. A leading BOM is removed, line endings are normalised to LF, and a trailing newline is added."],
              ["stdin", "string", "Optional, up to 64 KiB. Available on standard input."],
              ["files", "array", "Optional array of {path, content} text files written next to the program (up to 64 files, 256 KiB total). code stays the entry point and is the only file passed to the compiler."],
              ["timeout_s", "number", "Optional, at least 1, clamped to the server's maximum (default 30). Wall-clock timeout for the run phase in seconds (default 10)."],
            ]}
          />
          <p>Response fields:</p>
          <Table
            head={["Field", "Meaning"]}
            rows={[
              ["language", "Canonical id (\"py\" becomes \"python\")."],
              ["phase", "\"compile\" if the compiler failed or timed out, otherwise \"run\"."],
              [
                "exit_code",
                "Exit status of that phase. 137 means killed by SIGKILL (a timeout, memory limit, process limit or output flood); stderr or timed_out tells you which one.",
              ],
              ["timed_out", "true if the phase hit its timeout."],
              ["stdout, stderr", "UTF-8 text, each capped at 64 KiB."],
              ["truncated", "true if either stream was cut at the cap. Programs that flood far beyond it are killed."],
              ["compile_stderr", "Compiler warnings when compilation succeeded; empty otherwise (compile errors go to stderr)."],
              ["duration_ms", "Wall-clock time of that phase in milliseconds."],
            ]}
          />
          <p>
            <strong className="font-medium text-fg">Program failures are 200s.</strong> A compile
            error, an uncaught exception, a non-zero exit or a timeout all come back as a normal
            result. Only failures of the service itself use error status codes.
          </p>
          <CodeBlock code={compileError} title="200 OK for a compile error" />
        </Section>

        <Section id="errors" title="Errors">
          <p>Every non-2xx response has the same shape, with a stable machine-readable code:</p>
          <CodeBlock code={errorShape} title="429 Too Many Requests" />
          <Table
            head={["Status", "Code", "When"]}
            rows={[
              ["400", "unsupported_language", "Unknown language id or alias; the message lists the supported ones."],
              ["401", "unauthorized", "The server requires an API key (Authorization: Bearer …) and none or a wrong one was sent."],
              ["411", "length_required", "POST request without a Content-Length header."],
              ["413", "code_too_large, stdin_too_large, files_too_large, payload_too_large", "A size limit was exceeded."],
              ["422", "invalid_files", "A path in files is invalid, repeated or reserved for the run itself."],
              ["422", "validation_error", "Malformed request; details lists the offending fields."],
              ["429", "rate_limited", "Per-client or global rate limit hit. Honour the Retry-After header."],
              ["500", "runner_error", "The sandbox backend failed."],
              ["503", "no_capacity", "Every sandbox stayed busy for the whole queue window (a couple of seconds). Honour Retry-After and try again."],
            ]}
          />
          <p>
            API responses carry an <Code>X-Request-ID</Code> header (yours is echoed back if you send one).
            Successful runs also carry <Code>Server-Timing</Code> with the server-side phases in milliseconds
            (<Code>queue</Code>, <Code>acquire</Code>, <Code>create</Code> on cold starts, <Code>upload</Code>,{" "}
            <Code>compile</Code>, <Code>run</Code>, <Code>total</Code>); DevTools lists them in the
            request&rsquo;s Timing tab.
          </p>
        </Section>

        <Section id="languages" title="Languages">
          <p>
            Ids and aliases are accepted case-insensitively; the canonical id is echoed in the result.
            Versions below come live from <Code>GET /v1/languages</Code>.
          </p>
          <Table head={["Id", "File written", "Aliases", "Toolchain"]} rows={languageRows} />
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="font-medium text-fg">Java</strong>: Glimpse removes any{" "}
              <Code>package</Code> declaration and names the file after the first public class,
              interface, enum or record (<Code>public class Solution</Code> becomes{" "}
              <Code>Solution.java</Code>); otherwise it uses <Code>Main.java</Code>.
            </li>
            <li>
              <strong className="font-medium text-fg">TypeScript</strong>: Node runs the file
              directly with its built-in type stripping, which erases type-only syntax without type
              checking.
            </li>
            <li>
              <strong className="font-medium text-fg">Bash</strong>: Glimpse runs the script with{" "}
              <Code>bash main.sh</Code>, and the <Code>sh</Code>, <Code>shell</Code> and{" "}
              <Code>zsh</Code> fence tags map here.
            </li>
            <li>
              <strong className="font-medium text-fg">Rust</strong>: Single files compile with{" "}
              <Code>rustc -O --edition 2021</Code> using only the standard library.
            </li>
            <li>
              <strong className="font-medium text-fg">Kotlin</strong>: Write a top-level{" "}
              <Code>fun main()</Code>; compiling takes a few seconds.
            </li>
            <li>
              <strong className="font-medium text-fg">Go</strong>: Glimpse compiles a single file
              and rewrites any package clause other than <Code>main</Code> to{" "}
              <Code>package main</Code>. Only the standard library is available because sandboxes
              have no network to fetch modules.
            </li>
            <li>
              <strong className="font-medium text-fg">Python</strong>: numpy, pandas, requests,
              beautifulsoup4, python-dateutil and pytz are installed, though network calls fail.
            </li>
            <li>
              <strong className="font-medium text-fg">C / C++</strong>: C compiles with{" "}
              <Code>gcc -std=gnu17 -lm</Code> and C++ compiles with <Code>g++ -std=gnu++20</Code>,
              both with <Code>-O2 -Wall</Code> (warnings land in <Code>compile_stderr</Code>).
            </li>
          </ul>
        </Section>

        <Section id="limits" title="Limits">
          <Table
            head={["Limit", "Default"]}
            rows={[
              ["code", "64 KiB"],
              ["stdin", "64 KiB"],
              ["files", "Up to 64 files, 256 KiB total"],
              ["timeout_s", "1–30 s, default 10 (compile phase: 20–60 s depending on the language)"],
              ["stdout / stderr", "64 KiB each; truncated is set when cut"],
              ["per sandbox", limits.tone === "ok" && health.status === "ok" && health.health.runner === "docker" ? limits.text : "512 MiB memory, 1 CPU, 128 processes, 64 MiB scratch, no network"],
              ["rate limit", "30 runs per minute per client"],
            ]}
          />
          <p>All of these are configurable when you run your own instance.</p>
        </Section>

        <Section id="security" title="Security model">
          <p>
            With the Docker backend, every run gets its own container that Glimpse removes
            afterwards, so nothing is shared between requests. Each sandbox has no network, a
            read-only root filesystem with small tmpfs scratch space, memory, CPU and process
            limits, all Linux capabilities dropped, <Code>no-new-privileges</Code>, a non-root user
            and a hard <Code>SIGKILL</Code> timeout backed by a watchdog. The API and the sandbox
            are separate images, so the sandbox never contains application code or secrets.
          </p>
          <p>
            What it does <em>not</em> cover: kernel exploits (containers share the host kernel; use
            the Lambda backend or a micro-VM runtime if that is in your threat model), and anything
            that can run code in the API process itself. Read the{" "}
            <a
              className="link"
              href="https://github.com/daviskeene/glimpse/blob/main/docs/security.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              full security model
            </a>{" "}
            for every control and backend caveat.
          </p>
        </Section>

        <Section id="self-host" title="Self-hosting">
          <p>The whole stack is one command on any machine with Docker:</p>
          <CodeBlock
            code={`git clone https://github.com/daviskeene/glimpse && cd glimpse
docker compose up          # builds the sandbox image, serves the API on :8000`}
          />
          <p>
            Set <Code>GLIMPSE_API_KEYS</Code> to require bearer tokens, <Code>GLIMPSE_CORS_ORIGINS</Code> for
            your front-end, and <Code>GLIMPSE_RUNNER=lambda</Code> to use the AWS Lambda backend instead
            of Docker. The{" "}
            <a
              className="link"
              href="https://github.com/daviskeene/glimpse#readme"
              target="_blank"
              rel="noopener noreferrer"
            >
              README
            </a>{" "}
            and{" "}
            <a
              className="link"
              href="https://github.com/daviskeene/glimpse/blob/main/docs/deploy.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              deployment guide
            </a>{" "}
            cover the rest of the configuration.
          </p>
        </Section>
      </div>
    </div>
  );
}
