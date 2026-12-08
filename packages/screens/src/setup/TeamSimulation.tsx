// How the team works, shown instead of explained: one lane for each member of the team, and one piece of work
// drawn across them from the request to the merge. A bar is someone working, a line between lanes is a hand-off,
// and the marker moving across is now. One sentence under the lanes names the moment. Where a choice reaches the
// owner, the choice itself is shown the way it arrives: the options side by side, with a number for each thing they change.
import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Check, Crown, GitMerge, Pause, Play } from "lucide-react";
import type { AgentTemplate } from "@shiproom/domain";
import { RoleAvatar } from "../parts/identity";

interface Step { say: string; span: number; ms?: number; choice?: boolean } // span: how wide the step is drawn, relative to the others
interface Bar { lane: string; step: number; label: string; kind?: "wait" | "mark" }
interface Handoff { before: number; from: string; to: string } // drawn where step `before` begins

const STEP_MS = 2600;
const LAST_MS = 4000;
const CHOICE_MS = 6000; // long enough to read the numbers before one is picked

// A choice as it reaches the owner. The options are not named: what matters is that each one comes with its numbers,
// that neither wins on all of them, and that one is recommended and the owner picks.
const CHOICE = {
  options: ["Option A", "Option B"],
  recommended: 1, // also the one picked: the last column, which is the one the styles shade
  rows: [
    { label: "Time to build", values: ["2 days", "5 days"], best: 0 },
    { label: "Cost a month", values: ["$40", "$12"], best: 1 },
    { label: "Response time", values: ["180 ms", "90 ms"], best: 1 },
  ],
};

function scriptFor(lead: AgentTemplate, eng: AgentTemplate, reviewers: AgentTemplate[]) {
  const first = reviewers[0]?.id;
  const last = reviewers[reviewers.length - 1]?.id;
  const each = (step: number, label: string): Bar[] => reviewers.map((r) => ({ lane: r.id, step, label }));
  const steps: Step[] = [
    { say: "You say what you want.", span: 0.95 },
    { say: `The ${lead.title} turns it into a plan.`, span: 0.95 },
    { say: "Nothing is built until you approve it.", span: 1.3 },
    { say: `The ${eng.title} builds one task on its own branch.`, span: 1.35 },
    { say: "A choice that needs you arrives with its numbers. The work waits for you.", span: 1.75, ms: CHOICE_MS, choice: true },
    // With no reviewers there are few steps after the choice: they are drawn wider, so the choice has room beside its step.
    { say: "The work goes on with what you chose.", span: reviewers.length ? 1.15 : 2.6 },
  ];
  const bars: Bar[] = [
    { lane: "you", step: 0, label: "Ask" },
    { lane: lead.id, step: 1, label: "Plan" },
    { lane: "you", step: 2, label: "Approve" },
    { lane: eng.id, step: 3, label: "Build" },
    { lane: "you", step: 4, label: "You decide" },
    { lane: lead.id, step: 4, label: "Waits for you", kind: "wait" },
    { lane: eng.id, step: 4, label: "Waiting", kind: "wait" },
    { lane: eng.id, step: 5, label: "Build" },
  ];
  const hands: Handoff[] = [
    { before: 1, from: "you", to: lead.id },
    { before: 2, from: lead.id, to: "you" },
    { before: 3, from: "you", to: eng.id },
    { before: 4, from: eng.id, to: "you" },
    { before: 5, from: "you", to: eng.id },
  ];
  const end = (say: string, from: string) => {
    const n = steps.length;
    steps.push({ say, span: reviewers.length ? 1.3 : 2.6 });
    bars.push({ lane: lead.id, step: n, label: "Merge" }, { lane: "you", step: n, label: "Told", kind: "mark" }, { lane: "branch", step: n, label: "Merged", kind: "mark" });
    hands.push({ before: n, from: "you", to: "branch" }, { before: n, from, to: lead.id });
  };
  if (!first || !last) end("The tests pass, it is merged, and you are told.", eng.id);
  else {
    steps.push(
      { say: reviewers.length > 1 ? "The reviewers check the same commit, together." : `The ${reviewers[0].title} checks the commit.`, span: 1.3 },
      { say: "Everything not met goes back once, as one list.", span: 1 },
      { say: "One fix. Only what was not met is checked again.", span: 1.35 },
    );
    bars.push(...each(6, "Check"), { lane: eng.id, step: 7, label: "Fix" }, ...each(8, "Re-check"));
    hands.push({ before: 6, from: eng.id, to: last }, { before: 7, from: last, to: eng.id }, { before: 8, from: eng.id, to: last });
    end("Every check is met. It is merged, and you are told.", last);
  }
  return { steps, bars, hands };
}

const pct = (n: number) => `${+n.toFixed(3)}%`;

export function TeamSimulation({ lead, engineer, reviewers }: { lead: AgentTemplate; engineer: AgentTemplate; reviewers: AgentTemplate[] }) {
  const { steps, bars, hands } = scriptFor(lead, engineer, reviewers);
  const [at, setAt] = useState(0);
  // Motion the owner has asked the system to reduce does not start by itself; every step is still one click away.
  const [playing, setPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const i = Math.min(at, steps.length - 1); // the team can change while this step is open
  const ms = steps[i].ms ?? (i === steps.length - 1 ? LAST_MS : STEP_MS);
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => setAt((i + 1) % steps.length), ms);
    return () => window.clearTimeout(t);
  }, [playing, i, ms, steps.length]);

  const lanes = [
    { id: "you", title: "You", icon: <span className="avatar sm sim-you"><Crown size={13} /></span> },
    ...[lead, engineer, ...reviewers].map((t) => ({ id: t.id, title: t.title, icon: <RoleAvatar role={{ id: t.id, kind: t.kind }} size="sm" /> })),
    { id: "branch", title: "Project branch", icon: <span className="avatar sm sim-branch"><GitMerge size={13} /></span> },
  ];
  const row = (id: string) => lanes.findIndex((l) => l.id === id);
  // Where each step begins and ends across the track, as a share of its width.
  const total = steps.reduce((n, s) => n + s.span, 0);
  const x = steps.reduce<number[]>((xs, s) => [...xs, xs[xs.length - 1] + (s.span / total) * 100], [0]);
  // Whoever is working in this step: waiting is not working, and neither is being told.
  const busy = new Set(bars.filter((b) => b.step === i && !b.kind).map((b) => b.lane));
  const when = (step: number) => (step < i ? "past" : step === i ? "now" : "");

  return (
    <section className={`sim ${playing ? "playing" : ""} ${steps[i].choice ? "choosing" : ""}`} style={{ "--step": `${ms}ms` } as CSSProperties} aria-label="How work moves through this team">
      <div className="sim-body">
        <div className="sim-who" aria-hidden>
          {lanes.map((l) => (
            <div key={l.id} className={`sim-name ${busy.has(l.id) ? "on" : ""}`} title={l.title}>
              {l.icon}
              <span>{l.title}</span>
            </div>
          ))}
        </div>
        <div className="sim-track">
          <div className="sim-rows" aria-hidden>{lanes.map((l) => <div key={l.id} className={busy.has(l.id) ? "on" : undefined} />)}</div>
          <div className="sim-layer" role="img" aria-label={`One piece of work passing between ${lanes.map((l) => l.title).join(", ")}, in ${steps.length} steps.`}>
            {hands.map((h, n) => {
              const [a, b] = [row(h.from), row(h.to)].sort((p, q) => p - q);
              return <i key={n} className={`sim-hand ${when(h.before)}`} style={{ left: pct(x[h.before]), top: `calc(var(--lane) * ${a + 0.5})`, height: `calc(var(--lane) * ${b - a})` }} />;
            })}
            {bars.map((b, n) => (
              <span key={n} className={`sim-bar ${b.kind ?? ""} ${b.lane === "you" ? "you" : ""} ${when(b.step)}`}
                style={{ left: pct(x[b.step]), width: pct(x[b.step + 1] - x[b.step]), top: `calc(var(--lane) * ${row(b.lane)})` }}>
                <b>{b.label}</b>
              </span>
            ))}
            <i key={`${i}-${playing}`} className="sim-now" style={{ "--from": pct(x[i]), "--to": pct(x[i + 1]) } as CSSProperties} />
          </div>
          {/* Each step is a button over its own stretch of the track: click anywhere in it to stop there. */}
          <ol className="sim-steps">
            {steps.map((s, n) => (
              <li key={n} style={{ left: pct(x[n]), width: pct(x[n + 1] - x[n]) }}>
                <button className={n === i ? "now" : ""} aria-label={`Step ${n + 1} of ${steps.length}: ${s.say}`} aria-current={n === i ? "step" : undefined}
                  onClick={() => { setAt(n); setPlaying(false); }}>
                  <span aria-hidden>{n + 1}</span>
                </button>
              </li>
            ))}
          </ol>
          {steps[i].choice && (
            <div className="sim-choice" style={{ left: `calc(${pct(x[i + 1])} + 12px)`, top: `calc(var(--ruler) + var(--lane) * ${row("you")} + 3px)` }} aria-hidden>
              <i className="sim-pick"><Check size={11} strokeWidth={3} /></i>
              <span />
              {CHOICE.options.map((o, n) => <span key={o} className="h">{o}{n === CHOICE.recommended && <small>Recommended</small>}</span>)}
              {CHOICE.rows.map((r) => (
                <Fragment key={r.label}>
                  <span className="k">{r.label}</span>
                  {r.values.map((v, n) => <span key={n} className={n === r.best ? "v best" : "v"}>{v}</span>)}
                </Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="sim-foot">
        <button className="btn ghost icon-btn" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        {/* While it plays the line changes by itself, so it is announced only when the owner steps through it. */}
        <p aria-live={playing ? "off" : "polite"}>{steps[i].say}</p>
        <span className="sim-count" aria-hidden>{i + 1} / {steps.length}</span>
      </div>
    </section>
  );
}
