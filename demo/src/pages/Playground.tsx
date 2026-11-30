import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import CodeMirror from "@uiw/react-codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import { cn } from "@/lib/utils";
import { API_URL, GlimpseApiError, GlimpseError, client, type ExecuteResponse, type ServerTiming } from "@/lib/api";
import { LANGUAGES, DEFAULT_STDIN, byId } from "@/lib/languages";
import { editorTheme } from "@/lib/editorTheme";
import { describeLimits, useHealth } from "@/lib/health";
import CodeBlock, { CopyButton } from "@/components/CodeBlock";
import Tab from "@/components/Tab";
import LifecycleFigure from "@/components/LifecycleFigure";

type RunState =
  | { status: "idle" }
  | { status: "running"; startedAt: number }
  | { status: "done"; result: ExecuteResponse; roundTripMs: number; timing: ServerTiming | null }
  | { status: "error"; error: GlimpseError };

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const RUN_KEY = isMac ? "⌘↵" : "Ctrl+↵";

function summarize(result: ExecuteResponse): { tone: "ok" | "warn" | "bad"; text: string } {
  const ms = `${result.duration_ms} ms`;
  if (result.timed_out) return { tone: "warn", text: `Timed out after ${ms}` };
  if (result.exit_code === 0) return { tone: "ok", text: `Exit 0 in ${ms}` };
  if (result.exit_code === 137) return { tone: "bad", text: `Killed after ${ms}` };
  if (result.phase === "compile") return { tone: "bad", text: `Compile error, exit ${result.exit_code}` };
  return { tone: "bad", text: `Exit ${result.exit_code} in ${ms}` };
}

const toneDot = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad" };

/** `queue 0 ms, acquire 1 ms, upload 98 ms, run 140 ms` (everything but the total). */
function describeTiming(timing: ServerTiming): string {
  return Object.entries(timing)
    .filter(([phase]) => phase !== "total")
    .map(([phase, ms]) => `${phase} ${ms} ms`)
    .join(", ");
}

const curl = `curl -s ${API_URL}/v1/execute \\
  -H 'content-type: application/json' \\
  -d '{"language": "python", "code": "print(input()[::-1])", "stdin": "glimpse"}'`;

function explain(error: GlimpseError): string {
  if (!(error instanceof GlimpseApiError)) {
    return `${error.message}\n\nCheck that the API is running and reachable, or start a local server with:\n  git clone https://github.com/daviskeene/glimpse && cd glimpse\n  docker compose up\n\nYou can also build the demo with VITE_GLIMPSE_API_URL pointing at another server.`;
  }
  switch (error.code) {
    case "rate_limited":
      return `${error.message}\n\nThis server limits how many runs can start in a short window. Wait ${
        error.retryAfter ? `${error.retryAfter} ${error.retryAfter === 1 ? "second" : "seconds"}` : "a moment"
      } and try again.`;
    case "no_capacity":
      return `${error.message}\n\nEvery sandbox is busy right now. Wait ${
        error.retryAfter ? `${error.retryAfter} ${error.retryAfter === 1 ? "second" : "seconds"}` : "a second"
      } and try again.`;
    case "unauthorized":
      return `${error.message}\n\nThis server requires an API key, which the playground does not send. Call the API directly with an Authorization: Bearer header instead.`;
    default:
      return `${error.status} ${error.code}\n${error.message}`;
  }
}

export default function Playground() {
  const [langId, setLangId] = useState(LANGUAGES[0].id);
  const lang = byId(langId);
  const [code, setCode] = useState(lang.samples.hello);
  const [stdin, setStdin] = useState(DEFAULT_STDIN);
  const [timeoutS, setTimeoutS] = useState(10);
  const [state, setState] = useState<RunState>({ status: "idle" });
  const [elapsed, setElapsed] = useState(0);
  const [showRaw, setShowRaw] = useState(false);
  const health = useHealth();
  const limits = describeLimits(health);

  // Inputs also live in a ref (refreshed every render, and synchronously for `code` in
  // the editor's onChange) so a keyboard-shortcut run cannot see a stale editor buffer.
  const latest = useRef({ langId, code, stdin, timeoutS });
  latest.current = { langId, code, stdin, timeoutS };
  const inFlight = useRef(false);

  const run = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const { langId: language, code: source, stdin: input, timeoutS: timeout } = latest.current;
    const startedAt = performance.now();
    setElapsed(0);
    setState({ status: "running", startedAt });
    setShowRaw(false);
    try {
      const { meta, ...result } = await client.execute({ language, code: source, stdin: input, timeout_s: timeout });
      setState({ status: "done", result, roundTripMs: Math.round(performance.now() - startedAt), timing: meta.timing });
    } catch (err) {
      if (err instanceof GlimpseError) setState({ status: "error", error: err });
      else setState({ status: "error", error: new GlimpseError(String(err)) });
    } finally {
      inFlight.current = false;
    }
  }, []);

  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (state.status !== "running") return;
    const { startedAt } = state;
    const id = window.setInterval(() => setElapsed(performance.now() - startedAt), 47);
    return () => window.clearInterval(id);
  }, [state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The editor's own keymap handles Mod-Enter (and preventDefault()s it) when focused.
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void runRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const extensions = useMemo(
    () => [
      lang.editor(),
      editorTheme,
      EditorView.lineWrapping,
      Prec.highest(
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              void runRef.current();
              return true;
            },
          },
        ]),
      ),
    ],
    [lang],
  );

  const selectLanguage = (id: string) => {
    if (id === langId) return;
    setLangId(id);
    setCode(byId(id).samples.hello);
    setState({ status: "idle" });
  };

  // Each figure plays while the pointer is over its step. The first time the steps scroll
  // into view they also play once in order, which shows that they respond.
  const [hovered, setHovered] = useState<number | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = stepsRef.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: number[] = [];
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        for (let i = 0; i <= 4; i++) timers.push(window.setTimeout(() => setTour(i < 4 ? i : null), i * 1100));
      },
      { threshold: 0.6 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      timers.forEach(window.clearTimeout);
    };
  }, []);

  const running = state.status === "running";
  const summary = state.status === "done" ? summarize(state.result) : null;
  const ghost = "rounded-md px-2 py-1 text-[12px] text-fg-2 transition-colors hover:text-fg";

  return (
    <>
      <section className="max-w-2xl">
        <h1 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.025em] sm:text-[40px]">
          Run code you don&rsquo;t trust.
        </h1>
        <p className="mt-4 text-[17px] leading-[1.6] text-fg-2">
          Glimpse is an API that runs arbitrary code in fresh, ephemeral sandboxes. You can try it
          here or read the{" "}
          <Link to="/docs" className="link">
            API docs
          </Link>{" "}
          to get started.
        </p>
      </section>

      <section aria-label="Playground" className="mt-10 overflow-hidden rounded-xl bg-surface shadow-raised">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line p-2">
          <div role="tablist" aria-label="Language" className="scrollbar-thin flex min-w-0 gap-0.5 overflow-x-auto">
            {LANGUAGES.map((l) => (
              <Tab key={l.id} active={l.id === langId} onSelect={() => selectLanguage(l.id)}>
                {l.label}
              </Tab>
            ))}
          </div>
          <div className="flex">
            <button type="button" className={ghost} onClick={() => setCode(lang.samples.hello)}>
              Hello world
            </button>
            <button type="button" className={ghost} onClick={() => setCode(lang.samples.timeout)}>
              Infinite loop
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="flex flex-col border-b border-line lg:border-b-0 lg:border-r">
            <div className="h-[300px] sm:h-[360px]">
              <CodeMirror
                value={code}
                height="100%"
                theme="none"
                extensions={extensions}
                onChange={(v) => {
                  latest.current.code = v;
                  setCode(v);
                }}
                basicSetup={{
                  lineNumbers: true,
                  foldGutter: false,
                  highlightActiveLine: false,
                  highlightActiveLineGutter: false,
                  bracketMatching: true,
                  closeBrackets: true,
                  autocompletion: false,
                  indentOnInput: true,
                  tabSize: 4,
                }}
                className="h-full"
                aria-label="Code editor"
              />
            </div>
            <label className="flex items-baseline gap-4 border-t border-line px-4 py-3 font-mono text-[13px]">
              <span className="text-fg-3">stdin</span>
              <textarea
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                spellCheck={false}
                rows={1}
                placeholder="Text your program reads from standard input"
                className="block min-h-[1.7em] w-full resize-y bg-transparent leading-[1.7] text-fg placeholder:text-fg-3 focus:outline-none"
              />
            </label>
          </div>

          <div className="relative flex min-h-[220px] flex-col lg:min-h-0">
            {state.status === "done" && (
              <div className="absolute right-2 top-2 flex">
                <button type="button" onClick={() => setShowRaw((s) => !s)} className={cn(ghost, "bg-surface")}>
                  {showRaw ? "Show output" : "Show JSON"}
                </button>
                <CopyButton text={showRaw ? JSON.stringify(state.result, null, 2) : state.result.stdout} />
              </div>
            )}
            <div
              className="scrollbar-thin min-h-0 flex-1 overflow-auto p-4 font-mono text-[13px] leading-[1.7]"
              aria-live="polite"
            >
              {state.status === "idle" && (
                <p className="font-sans text-[14px] text-fg-3">
                  Press Run or {RUN_KEY} to run {lang.file} in a fresh sandbox.
                </p>
              )}
              {state.status === "running" && (
                <p className="font-sans text-[14px] text-fg-3">Running {lang.file} in a fresh sandbox.</p>
              )}
              {state.status === "error" && <pre className="whitespace-pre-wrap text-bad">{explain(state.error)}</pre>}
              {state.status === "done" &&
                (showRaw ? (
                  <pre className="whitespace-pre-wrap">{JSON.stringify(state.result, null, 2)}</pre>
                ) : (
                  <>
                    {state.result.compile_stderr && (
                      <pre className="mb-3 whitespace-pre-wrap text-warn">{state.result.compile_stderr}</pre>
                    )}
                    {state.result.stdout && <pre className="whitespace-pre-wrap">{state.result.stdout}</pre>}
                    {state.result.stderr && <pre className="whitespace-pre-wrap text-bad">{state.result.stderr}</pre>}
                    {!state.result.stdout && !state.result.stderr && (
                      <p className="font-sans text-[14px] text-fg-3">The program printed nothing.</p>
                    )}
                  </>
                ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => void run()}
              disabled={running}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-fg px-3.5 text-[14px] font-medium text-bg transition-transform duration-150 active:scale-[0.97] disabled:cursor-progress disabled:opacity-60"
            >
              Run
              <kbd className="hidden font-sans text-[12px] opacity-60 sm:inline">{RUN_KEY}</kbd>
            </button>
            <label className="flex items-center gap-2 text-[13px] text-fg-2">
              Timeout
              <input
                type="number"
                min={1}
                max={30}
                value={timeoutS}
                onChange={(e) => setTimeoutS(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                className="h-9 w-14 rounded-lg border border-line bg-transparent text-center font-mono text-fg transition-colors hover:border-line-strong"
              />
              seconds
            </label>
          </div>

          <p className="flex flex-wrap items-center gap-x-3 px-1 text-[13px] tabular-nums text-fg-2">
            {running && <span>Running for {(elapsed / 1000).toFixed(1)} s</span>}
            {state.status === "error" && (
              <span className="text-bad">
                {state.error instanceof GlimpseApiError
                  ? `${state.error.status} ${state.error.code}`
                  : `Could not reach ${API_URL}`}
              </span>
            )}
            {state.status === "done" && summary && (
              <>
                <span className="flex items-center gap-2 text-fg">
                  <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", toneDot[summary.tone])} />
                  {summary.text}
                </span>
                {state.result.truncated && <span>output truncated</span>}
                <span className="text-fg-3" title={state.timing ? describeTiming(state.timing) : undefined}>
                  {(state.roundTripMs / 1000).toFixed(2)} s round trip
                </span>
              </>
            )}
          </p>
        </div>
      </section>

      {limits.tone === "warn" && (
        <p className="mt-4 text-[14px] text-warn">
          This server uses the unsafe-local runner, which runs code on the host without any isolation.
        </p>
      )}

      <section className="mt-24" aria-labelledby="process-heading">
        <h2 id="process-heading" className="text-[20px] font-semibold tracking-[-0.015em]">
          What happens when you press Run
        </h2>
        <ol ref={stepsRef} className="mt-8 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              {
                stage: "create",
                title: "Each run gets a fresh sandbox",
                body:
                  limits.tone === "ok" && health.status === "ok" && health.health.runner === "docker"
                    ? `Its limits are ${limits.text}. It has a read-only root filesystem, drops all Linux capabilities and runs as a non-root user.`
                    : "The sandbox has no network, a read-only root filesystem, and memory, CPU and process limits. It drops all Linux capabilities and runs as a non-root user.",
              },
              {
                stage: "files",
                title: "Your files go in",
                body: `Glimpse writes ${lang.file} and your stdin into a clean tmpfs at /work, where nothing from any previous run exists.`,
              },
              {
                stage: "deadline",
                title: lang.compiled ? "It compiles, then runs under a timeout" : "It runs under a hard timeout",
                body: `${lang.compiled ? "The compiler runs first with its own timeout. Then a" : "A"} supervisor kills the whole process group at ${timeoutS} ${timeoutS === 1 ? "second" : "seconds"}, and the runner kills the sandbox if anything hangs.`,
              },
              {
                stage: "destroy",
                title: "Glimpse destroys the sandbox",
                body: "The output, exit code and timing come back as one JSON object, and Glimpse removes the sandbox without ever reusing it.",
              },
            ] as const
          ).map((step, i) => (
            <li
              key={step.stage}
              onPointerEnter={() => setHovered(i)}
              onPointerLeave={() => setHovered(null)}
              className="text-[14px] leading-[1.6]"
            >
              <LifecycleFigure stage={step.stage} active={hovered === i || tour === i} seconds={timeoutS} />
              <h3 className="mt-4 font-medium">{step.title}</h3>
              <p className="mt-1 text-fg-2">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-24" aria-labelledby="request-heading">
        <h2 id="request-heading" className="text-[20px] font-semibold tracking-[-0.015em]">
          Call it from your own code
        </h2>
        <p className="mt-3 max-w-2xl text-[15px] leading-[1.6] text-fg-2">
          The playground makes one request, and your product can make the same one. The{" "}
          <Link to="/docs" className="link">
            docs
          </Link>{" "}
          cover the response, errors and limits, and the whole service runs on your own machine
          with one Docker command.
        </p>
        <CodeBlock code={curl} className="mt-6" />
      </section>
    </>
  );
}
