import { useEffect, useRef, useState } from "react";

export type Stage = "create" | "files" | "deadline" | "destroy";

type P3 = [number, number, number];

const COS30 = Math.cos(Math.PI / 6);

/** Isometric projection: x runs down to the right, y down to the left, z straight up. */
const project = ([x, y, z]: P3) => `${((x - y) * COS30).toFixed(2)},${((x + y) / 2 - z).toFixed(2)}`;

const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

const STROKE = { strong: "var(--fg)", quiet: "var(--line-strong)", warn: "var(--warn)" };

function Face({
  points,
  tone = "strong",
  dashed,
  hollow,
}: {
  points: P3[];
  tone?: keyof typeof STROKE;
  dashed?: boolean;
  hollow?: boolean;
}) {
  return (
    <polygon
      points={points.map(project).join(" ")}
      // Faces are filled with the page colour so nearer faces hide the lines behind them.
      fill={hollow ? "none" : "var(--bg)"}
      stroke={STROKE[tone]}
      strokeDasharray={dashed ? "3 3" : undefined}
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  );
}

/** The six faces of an axis-aligned box whose near-bottom corner sits at (x, y, z). */
function faces(x: number, y: number, z: number, w: number, d: number, h: number) {
  const [X, Y, Z] = [x + w, y + d, z + h];
  return {
    floor: [[x, y, z], [X, y, z], [X, Y, z], [x, Y, z]] as P3[],
    top: [[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]] as P3[],
    backLeft: [[x, y, z], [x, Y, z], [x, Y, Z], [x, y, Z]] as P3[],
    backRight: [[x, y, z], [X, y, z], [X, y, Z], [x, y, Z]] as P3[],
    frontLeft: [[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]] as P3[],
    frontRight: [[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]] as P3[],
  };
}

function Box({
  at,
  size,
  tone,
  dashed,
  hollow,
}: {
  at: P3;
  size: P3;
  tone?: keyof typeof STROKE;
  dashed?: boolean;
  hollow?: boolean;
}) {
  const f = faces(...at, ...size);
  return (
    <>
      <Face points={f.frontLeft} tone={tone} dashed={dashed} hollow={hollow} />
      <Face points={f.frontRight} tone={tone} dashed={dashed} hollow={hollow} />
      <Face points={f.top} tone={tone} dashed={dashed} hollow={hollow} />
    </>
  );
}

const Ground = () => <Face points={faces(-10, -10, 0, 80, 80, 0).floor} tone="quiet" hollow />;

/** A dashed outline of the sandbox grows into a solid box. */
function Create({ t }: { t: number }) {
  return (
    <>
      <Ground />
      <g opacity={1 - t}>
        <Box at={[0, 0, 0]} size={[60, 60, 60]} tone="quiet" dashed hollow />
      </g>
      <Box at={[0, 0, 0]} size={[60, 60, lerp(4, 60, t)]} />
    </>
  );
}

/** A file drops into the open sandbox and disappears behind its front walls. */
function Files({ t }: { t: number }) {
  const walls = faces(0, 0, 0, 60, 60, 60);
  return (
    <>
      <Ground />
      <Face points={walls.backLeft} tone="quiet" />
      <Face points={walls.backRight} tone="quiet" />
      <Box at={[12, 17, lerp(76, 2, t)]} size={[36, 26, 4]} />
      <Face points={walls.frontLeft} />
      <Face points={walls.frontRight} />
    </>
  );
}

/** One slice per second of the timeout fills in until the run reaches the wall. */
function Deadline({ t, seconds }: { t: number; seconds: number }) {
  const step = 64 / seconds;
  const elapsed = Math.round(t * seconds);
  return (
    <g transform="translate(-7 0)">
      {Array.from({ length: seconds }, (_, i) => (
        <Face
          key={i}
          points={faces(i * step, 5, 0, 0, 50, 40).frontRight}
          tone={i < elapsed ? "strong" : "quiet"}
        />
      ))}
      <Box at={[68, 0, 0]} size={[3, 60, 58]} tone={elapsed === seconds ? "warn" : "strong"} />
    </g>
  );
}

/** The sandbox fades to an outline while the result slides out of it. */
function Destroy({ t }: { t: number }) {
  return (
    <>
      <Ground />
      <g opacity={lerp(1, 0.35, t)}>
        <Box at={[0, 0, 0]} size={[60, 60, 60]} tone={t > 0.5 ? "quiet" : "strong"} dashed={t > 0.5} hollow={t > 0.5} />
      </g>
      <g opacity={t}>
        <Box at={[lerp(20, 64, t), 17, 0]} size={[30, 26, 4]} />
      </g>
    </>
  );
}

/** Eases a value toward 1 while `active` and back toward 0 otherwise; a change mid-flight continues from where it is. */
function useProgress(active: boolean) {
  const [t, setT] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    const target = active ? 1 : 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target;
      setT(target);
      return;
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      current.current += (target - current.current) * (1 - Math.exp(-(now - last) / 160));
      last = now;
      if (Math.abs(target - current.current) < 0.002) current.current = target;
      else frame = requestAnimationFrame(tick);
      setT(current.current);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return t;
}

export default function LifecycleFigure({
  stage,
  active,
  seconds,
}: {
  stage: Stage;
  active: boolean;
  /** The run timeout, which sets how many slices the deadline figure draws. */
  seconds: number;
}) {
  const t = useProgress(active);
  return (
    <svg viewBox="-75 -80 150 160" className="w-full max-w-[220px]" aria-hidden>
      {stage === "create" && <Create t={t} />}
      {stage === "files" && <Files t={t} />}
      {stage === "deadline" && <Deadline t={t} seconds={seconds} />}
      {stage === "destroy" && <Destroy t={t} />}
    </svg>
  );
}
