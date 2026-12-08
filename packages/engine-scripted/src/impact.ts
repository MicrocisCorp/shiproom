// The script's impact check. In the real app the Architect works these numbers out from the repository
// (lines, files, languages), the plan's measured pace and the vendors' usage history. Here they are derived
// from the project's sample figures so the flow and its screens can be judged.
import type { Impact, Metric } from "@shiproom/protocol";
import type { TradeoffSpec } from "@shiproom/tradeoff";

export interface MissionFacts {
  name: string;
  deadline: string; // "Dec 12"
  projected: string; // "Dec 10"
  progress: number; // 0..1
  tasksDone: number;
  tasksTotal: number;
}

const LANGS = ["python", "rust", "go", "golang", "kotlin", "swift", "flutter", "dart", "java", "c#", "react native", "vue", "angular", "svelte", "django", "rails", "ruby", "php", "elixir"];

const CHANGE = /\b(change|switch|move|migrate|rewrite|replace|instead|use|drop|remove|cut|add|also|include|extend|postpone|delay|deadline|scope)\b/i;

export function looksLikeChange(text: string) {
  return CHANGE.test(text) && text.trim().split(/\s+/).length >= 3;
}

function shift(date: string, days: number) {
  const year = 2026;
  const d = new Date(`${date} ${year} 12:00`);
  if (Number.isNaN(d.getTime())) return date;
  d.setDate(d.getDate() + Math.round(days));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function daysBetween(a: string, b: string) {
  const x = new Date(`${a} 2026 12:00`).getTime();
  const y = new Date(`${b} 2026 12:00`).getTime();
  return Math.round((y - x) / 86400000);
}


// The Architect's measured impact as a trade-off model: "today" (keep the plan), "asked" and each alternative.
// Days scale with the team's velocity, which the owner can change to see how sensitive the estimate is.
interface Row { days: number; lines: number; tasks: number; usage: number; high: number }
function impactModel(f: MissionFacts, rows: Record<string, Row>): TradeoffSpec {
  const buffer = daysBetween(f.projected, f.deadline);
  const pick = (k: keyof Row) => Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, String(r[k])]));
  const scaled = Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, `${r.days} * 1.4 / velocity`]));
  return {
    author: "Architect", basis: "velocity over the last 7 days, the codebase and provider usage", baseline: "today", focus: "buffer",
    headline: ["buffer", "lines", "usage"], short: { today: "Keep plan", asked: "As asked", hybrid: "Hybrid", later: "After beta", hide: "Hide it", keep: "Preview early", after: "After beta" },
    inputs: [{ id: "velocity", label: "Team velocity (tasks per day)", value: 1.4, min: 0.5, max: 3, step: 0.1, format: "dec", sweep: true }],
    metrics: [
      { id: "days", label: "Extra working days", perspective: "Time", format: "days", better: "lower", formula: scaled },
      { id: "buffer", label: `Buffer before ${f.deadline}`, perspective: "Time", format: "days", better: "higher", formula: { "*": `${buffer} - days` } },
      { id: "lines", label: "Finished code thrown away (lines)", perspective: "Long term", format: "int", better: "lower", formula: pick("lines") },
      { id: "tasks", label: "Tasks added", perspective: "Time", format: "int", better: "lower", formula: pick("tasks") },
      { id: "usage", label: "Extra Claude window used", perspective: "Cost", format: "pct", better: "lower", formula: pick("usage") },
      { id: "high", label: "High risks", perspective: "Long term", format: "int", better: "lower", formula: pick("high") },
    ],
  };
}
const today: Row = { days: 0, lines: 0, tasks: 0, usage: 0, high: 0 };

function deadlineMetric(f: MissionFacts, deltaDays: number): Metric {
  const projected = shift(f.projected, deltaDays);
  const late = daysBetween(f.deadline, projected);
  return {
    label: "Deadline",
    value: `${deltaDays > 0 ? "+" : deltaDays < 0 ? "−" : "±"}${Math.abs(deltaDays)} day${Math.abs(deltaDays) === 1 ? "" : "s"}`,
    sub: late > 0 ? `Projected ${projected} · ${late} day${late === 1 ? "" : "s"} past your ${f.deadline} deadline` : `Projected ${projected} · ${-late} day${late === -1 ? "" : "s"} of buffer before ${f.deadline}`,
    tone: late > 0 ? "bad" : late > -1 ? "warn" : deltaDays > 0 ? "neutral" : "good",
  };
}

export function assess(id: string, text: string, f: MissionFacts, time: string): Impact {
  const t = text.toLowerCase();
  const lang = LANGS.find((l) => new RegExp(`\\b${l.replace("#", "\\#")}\\b`).test(t));
  const LOC = 13860;
  const velocity = 1.4;
  const basis = [
    `Velocity: ${velocity} tasks/day, measured over the last 7 days`,
    `Codebase: ${LOC.toLocaleString()} lines in 212 files (TypeScript 86%, Swift 9%, other 5%)`,
    `Usage: about 3.1% of your Claude Max window per task, 1.8% of Codex Pro`,
    `Plan: ${f.tasksDone} of ${f.tasksTotal} tasks done, deadline ${f.deadline}, projected ${f.projected}`,
  ];

  if (lang || /\b(rewrite|re-?platform|change (the )?(tech|stack|framework|language))\b/.test(t)) {
    const name = lang ? lang.replace(/\b\w/g, (c) => c.toUpperCase()) : "the new stack";
    const delta = 11;
    const redone = Math.max(1, f.tasksDone - 1);
    return {
      id, request: text, status: "pending", time, verdict: "push-back",
      stance: `I'd push back on this. ${f.name} is a native mobile app built on TypeScript and Expo. Moving to ${name} now discards most finished work and misses your deadline by ${daysBetween(f.deadline, shift(f.projected, delta))} days, without a user-facing gain I can measure.`,
      metrics: [
        deadlineMetric(f, delta),
        { label: "Work thrown away", value: "9,840 lines", sub: `71% of the code · ${redone} of ${f.tasksDone} finished tasks`, tone: "bad" },
        { label: "Extra tasks", value: `+${redone + 3}`, sub: `${redone} finished tasks redone, 3 new (toolchain, audio bridge, store build)`, tone: "bad" },
        { label: "Subscription usage", value: "+46%", sub: "of your Claude Max window · +18% of Codex Pro", tone: "warn" },
        { label: "Risk", value: "High", sub: `3 risks, 2 rated high`, tone: "bad" },
        { label: "Confidence", value: "± 3 days", sub: "On the deadline estimate", tone: "neutral" },
      ],
      changes: [
        `Rewrite 148 of 212 files in ${name}`,
        "Replace Expo, React Native and 23 npm dependencies",
        "Rebuild the iOS build and TestFlight pipeline (milestone 4, about 2 days)",
        "Re-review everything already approved by Security and UX (≈ 9 reviews)",
        "Narration timing tests re-written: 24 tests, currently passing",
      ],
      risks: [
        { text: `${name} mobile frameworks have limited support for precise audio timing on iOS`, likelihood: "High", effect: "Word highlighting may drift, the core feature" },
        { text: "App Store review of a non-native toolchain build", likelihood: "Medium", effect: "Could add 3–5 days to the beta" },
        { text: "Team velocity drops while agents learn the new codebase", likelihood: "High", effect: "Estimate could grow by the ± 3 days shown" },
      ],
      alternatives: [
        { id: "hybrid", label: `Keep the app in TypeScript, use ${name} for back-end and content tools`, detail: `New services (lesson import, audio processing) in ${name}; the app stays as built.`, numbers: "+1.5 days · 0 lines thrown away · deadline kept with 0.5 day buffer", recommended: true, projected: shift(f.projected, 1.5), deltaDays: 1.5 },
        { id: "later", label: "Revisit after the beta", detail: "Ship the beta on the current stack, then decide with real usage data.", numbers: "0 days now · decision on Dec 15", projected: f.projected, deltaDays: 0 },
      ],
      basis, asIsProjected: shift(f.projected, delta), asIsDeltaDays: delta,
      model: impactModel(f, { today, asked: { days: delta, lines: 9840, tasks: redone + 3, usage: 46, high: 2 }, hybrid: { days: 1.5, lines: 0, tasks: 1, usage: 5, high: 0 }, later: today }),
    };
  }

  if (/\b(remove|drop|cut|without|skip)\b/.test(t)) {
    const delta = -1.5;
    return {
      id, request: text, status: "pending", time, verdict: "go",
      stance: "This is low risk and gives time back. The only cost is one finished task that will be removed.",
      metrics: [
        deadlineMetric(f, delta),
        { label: "Work thrown away", value: "620 lines", sub: "4% of the code · 1 finished task", tone: "warn" },
        { label: "Extra tasks", value: "−2", sub: "2 planned tasks removed", tone: "good" },
        { label: "Subscription usage", value: "−6%", sub: "of your Claude Max window", tone: "good" },
        { label: "Risk", value: "Low", sub: "1 risk", tone: "good" },
        { label: "Confidence", value: "± 0.5 days", sub: "On the deadline estimate", tone: "neutral" },
      ],
      changes: ["Delete 7 files and 2 routes", "Update 3 screens that link to it", "Remove 6 tests"],
      risks: [{ text: "Pilot families who used it may notice it's gone", likelihood: "Medium", effect: "Mention it in the beta notes" }],
      alternatives: [{ id: "hide", label: "Hide it behind a setting instead", detail: "Keep the code, turn it off for the beta.", numbers: "−1 day · 0 lines thrown away", projected: shift(f.projected, -1), deltaDays: -1 }],
      basis, asIsProjected: shift(f.projected, delta), asIsDeltaDays: delta,
      model: impactModel(f, { today, asked: { days: delta, lines: 620, tasks: -2, usage: -6, high: 0 }, hide: { days: -1, lines: 0, tasks: -1, usage: -4, high: 0 } }),
    };
  }

  if (/\b(deadline|postpone|delay|earlier|sooner|faster)\b/.test(t)) {
    const delta = 0;
    return {
      id, request: text, status: "pending", time, verdict: "caution",
      stance: "I can do this, but bringing the date in removes all buffer. Here is what has to give.",
      metrics: [
        { label: "Deadline", value: "−3 days", sub: `New deadline ${shift(f.deadline, -3)} · projected ${f.projected} is 1 day late`, tone: "bad" },
        { label: "Work thrown away", value: "0 lines", sub: "Nothing discarded", tone: "good" },
        { label: "Extra tasks", value: "−3", sub: "Parent view, streaks and accessibility pass move after the beta", tone: "warn" },
        { label: "Subscription usage", value: "+12%", sub: "Second engineer to parallelise", tone: "warn" },
        { label: "Risk", value: "Medium", sub: "2 risks", tone: "warn" },
        { label: "Confidence", value: "± 1.5 days", sub: "On the deadline estimate", tone: "neutral" },
      ],
      changes: ["Add a second engineer on milestone 3", "Move 3 tasks to after the beta", "The Architect drift checks every 5 min instead of 10"],
      risks: [
        { text: "Two engineers editing nearby code", likelihood: "Medium", effect: "More review rounds" },
        { text: "Accessibility pass skipped for the beta", likelihood: "High", effect: "VoiceOver users have a weaker experience" },
      ],
      alternatives: [{ id: "keep", label: `Keep ${f.deadline} and ship a smaller preview earlier`, detail: "A TestFlight preview of the reading core only, 3 days earlier.", numbers: "0 days on the main deadline · preview Dec 9", recommended: true, projected: f.projected, deltaDays: 0 }],
      basis, asIsProjected: f.projected, asIsDeltaDays: delta, newDeadline: shift(f.deadline, -3),
      model: impactModel(f, { today, asked: { days: 3, lines: 0, tasks: -3, usage: 12, high: 1 }, keep: { days: 0, lines: 0, tasks: 1, usage: 3, high: 0 } }),
    };
  }

  // Additive change: a new feature or behaviour.
  const delta = 2;
  return {
    id, request: text, status: "pending", time, verdict: "caution",
    stance: "This fits, but it uses most of your buffer. I'd only take it if it matters for the beta.",
    metrics: [
      deadlineMetric(f, delta),
      { label: "Work thrown away", value: "0 lines", sub: "Builds on what exists", tone: "good" },
      { label: "Extra tasks", value: "+3", sub: "1 new screen, 1 setting, 1 test suite", tone: "warn" },
      { label: "Subscription usage", value: "+9%", sub: "of your Claude Max window", tone: "neutral" },
      { label: "Risk", value: "Low", sub: "1 risk", tone: "good" },
      { label: "Confidence", value: "± 1 day", sub: "On the deadline estimate", tone: "neutral" },
    ],
    changes: ["About 1,100 new lines in 9 files", "1 new setting, 2 screens touched", "UX and Accessibility review added for the new screen"],
    risks: [{ text: "Leaves 0 days of buffer for anything else", likelihood: "Medium", effect: "Any surprise moves the deadline" }],
    alternatives: [{ id: "after", label: "Add it right after the beta", detail: "Queue it as the first task of the next mission.", numbers: "0 days now · keeps 2 days of buffer", recommended: true, projected: f.projected, deltaDays: 0 }],
    basis, asIsProjected: shift(f.projected, delta), asIsDeltaDays: delta,
    model: impactModel(f, { today, asked: { days: delta, lines: 0, tasks: 3, usage: 9, high: 0 }, after: today }),
  };
}
