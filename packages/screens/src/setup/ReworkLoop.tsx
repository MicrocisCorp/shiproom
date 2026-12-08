// What the timeline above is for, drawn the same way: the same work with and without Shiproom, on one time axis.
// Without it, a choice the owner never saw is built on, found late and redone, and then it happens again. With it,
// the owner makes the choice once and the work is merged. The figures under the lanes are published ones, with
// their source: nothing here is a measurement of Shiproom itself.
import { Check, RotateCcw, X } from "lucide-react";

interface Seg { label: string; span: number; kind?: "guess" | "found" | "redo" | "you" | "mark" }

// One turn of the loop: something goes in that the owner never saw, it is built on, the owner finds out, and the
// work is done again. What goes in differs each time (a guess, something the agent made up, a decision the owner
// would not have made), so each turn names a different one; all three are drawn the same way ("guess").
const turn = (cause: string, span: number): Seg[] => [
  { label: cause, span, kind: "guess" },
  { label: "Build", span: 1.05 },
  { label: "Found late", span: 1.45, kind: "found" },
  { label: "Redo", span: 1.2, kind: "redo" },
];
const WITHOUT: Seg[] = [
  { label: "Build", span: 1.05 },
  ...turn("Guess", 1.25),
  ...turn("Hallucination", 1.8),
  { label: "Bad decision", span: 1.75, kind: "guess" },
];
const WITH: Seg[] = [
  { label: "Build", span: 1.05 },
  { label: "You choose", span: 1.6, kind: "you" },
  { label: "Build", span: 1.05 },
  { label: "Merged, and it stays", span: 3, kind: "mark" },
];
const TOTAL = WITHOUT.reduce((n, s) => n + s.span, 0);
const MONTHS = 3; // the stretch of time the lanes are drawn across

const FIGURES = [
  { n: "40–50%", of: "of the effort on a typical project is rework that could have been avoided" },
  { n: "80%", of: "of that rework comes from 20% of the problems" },
  { n: "100×", of: "what a problem often costs to fix after release, against fixing it up front" },
];

const pct = (n: number) => `${+((n / TOTAL) * 100).toFixed(3)}%`;

function Lane({ segs, row, fade }: { segs: Seg[]; row: number; fade?: boolean }) {
  let at = 0;
  return (
    <div className={fade ? "sim-fade" : undefined}>
      {segs.map((s, n) => {
        const left = at;
        at += s.span;
        return (
          <span key={n} className={`sim-bar ${s.kind ?? ""} ${s.kind === "mark" ? "past" : ""}`} style={{ left: pct(left), width: pct(s.span), top: `calc(var(--lane) * ${row})` }}>
            <b>{s.kind === "redo" && <RotateCcw size={12} aria-hidden />}{s.label}</b>
          </span>
        );
      })}
    </div>
  );
}

export function ReworkLoop() {
  const say = (segs: Seg[]) => segs.map((s) => s.label.toLowerCase()).join(", ");
  return (
    <section className="sim cost" aria-labelledby="cost-title">
      <div className="sim-body">
        <div className="sim-who" aria-hidden>
          <div className="sim-name without"><span className="avatar sm"><X size={13} strokeWidth={2.5} /></span><span>Without Shiproom<small>The rework repeats</small></span></div>
          <div className="sim-name with"><span className="avatar sm"><Check size={13} strokeWidth={2.5} /></span><span>With Shiproom<small>You decide once</small></span></div>
        </div>
        <div className="sim-track">
          <div className="sim-months" aria-hidden>
            {Array.from({ length: MONTHS }, (_, n) => <span key={n} style={{ left: `${(n / MONTHS) * 100}%` }}>Month {n + 1}</span>)}
          </div>
          <div className="sim-rows" aria-hidden><div className="without" /><div className="with" /></div>
          <div className="sim-layer" role="img"
            aria-label={`Without Shiproom: ${say(WITHOUT)}, and so on for months. With Shiproom: ${say(WITH)}, inside the first month.`}>
            <Lane segs={WITHOUT} row={0} fade />
            <Lane segs={WITH} row={1} />
            <i className="sim-run" />
          </div>
        </div>
      </div>
      <dl className="sim-figures">
        {FIGURES.map((f) => <div key={f.n}><dt>{f.n}</dt><dd>{f.of}</dd></div>)}
      </dl>
      <p className="sim-source">Boehm and Basili, “Software Defect Reduction Top 10 List”, IEEE Computer, 2001. Measured across software projects in general.</p>
    </section>
  );
}
