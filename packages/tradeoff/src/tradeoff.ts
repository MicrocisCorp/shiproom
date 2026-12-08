// Trade-off models: every recommendation an agent makes arrives as data, never as code.
// The agent describes the assumptions (with ranges), the options and one formula per option for each
// metric; Shiproom renders it with its own components and evaluates the formulas in a sandboxed
// expression engine (mathjs, no access to the app or the network). In the real app this spec is the
// payload of Shiproom's custom "TradeoffModel" component in an A2UI message (see docs/decisions.md, rule 14).
import { create, all, type EvalFunction } from "mathjs";

const math = create(all);
const parseFormula = math.parse;
const compile = math.compile; // kept before the lock-down below, as the mathjs security guide shows
// Formulas are arithmetic only: take away everything that could reach outside the expression.
const blocked = ["import", "createUnit", "evaluate", "parse", "simplify", "derivative", "resolve", "reviver", "compile", "chain"];
math.import(Object.fromEntries(blocked.map((n) => [n, () => { throw new Error(`${n} is not allowed in a trade-off formula`); }])), { override: true });

// Perspectives are whatever the agent judges this decision touches (cost, growth, security, data…), not a fixed list.
export type Perspective = string;
export type Format = "money" | "money-fine" | "int" | "dec" | "pct" | "ms" | "days" | "mb" | "per-min" | "min";

export interface TradeoffInput {
  id: string; label: string; value: number; min: number; max: number; step: number;
  format: Format; scale?: "log";
  sweep?: boolean; // the chart's horizontal axis (usually the number of users)
}
export interface TradeoffMetric {
  id: string; label: string; perspective: Perspective; format: Format; better: "lower" | "higher";
  formula: Record<string, string>; // option id → expression over inputs and earlier metrics
  chart?: "line" | "bar"; // the agent's pick from Shiproom's chart catalog; default: line when it moves with the sweep input
}
export interface TradeoffSpec {
  author: string; // role title of the agent that built the model
  basis: string; // where the numbers come from, in one line
  baseline: string; // option id for "today"
  focus?: string; // metric charted first
  headline?: string[]; // metrics summed up in one line above the table
  short?: Record<string, string>; // option id → a one- or two-word name for columns and the chart
  inputs: TradeoffInput[];
  metrics: TradeoffMetric[];
}

export type Values = Record<string, number>;
// Only scalar arithmetic, comparisons and conditionals are accepted from live sessions and saved logs.
const operators = new Set(["+", "-", "*", "/", "^", "==", "!=", "<", "<=", ">", ">="]);
export function formulaProblem(src: string, symbols: ReadonlySet<string>): string | null {
  try {
    if (src.length > 350) return "Formula is too long.";
    const root = parseFormula(src);
    let problem: string | null = null;
    root.traverse(node => {
      if (math.isConstantNode(node) && typeof node.value === "number" && Number.isFinite(node.value)) return;
      if (math.isSymbolNode(node) && symbols.has(node.name)) return;
      if (math.isOperatorNode(node) && operators.has(node.op) && !node.implicit) return;
      if (math.isParenthesisNode(node) || math.isConditionalNode(node)) return;
      problem = "Use scalar arithmetic with inputs and earlier metrics.";
    });
    return problem;
  } catch { return "Invalid arithmetic expression."; }
}

const cache = new Map<string, EvalFunction>();
const compiled = (src: string) => {
  let f = cache.get(src);
  if (!f) {
    f = compile(src);
    if (cache.size >= 2048) cache.delete(cache.keys().next().value!);
    cache.set(src, f);
  }
  return f;
};

// Evaluate every metric for one option, in order, so later metrics can use earlier ones (cost → cost per user).
export function evaluate(spec: TradeoffSpec, option: string, inputs: Values): Values {
  const scope: Values = { ...inputs };
  const out: Values = {};
  for (const m of spec.metrics) {
    const src = m.formula[option] ?? m.formula["*"];
    let v = NaN;
    try { v = Number(compiled(src).evaluate({ ...scope })); } catch { v = NaN; }
    scope[m.id] = v;
    out[m.id] = v;
  }
  return out;
}

export const defaults = (spec: TradeoffSpec): Values => Object.fromEntries(spec.inputs.map((i) => [i.id, i.value]));

// Points across the sweep input's range (log-spaced when the input is), for the chart.
export function sweep(spec: TradeoffSpec, inputs: Values, metric: string, options: string[], n = 48) {
  const s = spec.inputs.find((i) => i.sweep);
  if (!s) return [];
  const at = (k: number) => (s.scale === "log" ? Math.exp(Math.log(s.min) + (Math.log(s.max) - Math.log(s.min)) * k) : s.min + (s.max - s.min) * k);
  return Array.from({ length: n }, (_, i) => {
    const x = at(i / (n - 1));
    const row: Record<string, number> = { x };
    for (const o of options) row[o] = evaluate(spec, o, { ...inputs, [s.id]: x })[metric];
    return row;
  });
}

// Where one option overtakes the other on the sweep (e.g. "reuse is cheaper above 140 users").
export function crossover(points: Record<string, number>[], a: string, b: string): number | null {
  for (let i = 1; i < points.length; i++) {
    const d0 = points[i - 1][a] - points[i - 1][b];
    const d1 = points[i][a] - points[i][b];
    if (d0 === 0) return points[i - 1].x;
    if (Math.sign(d0) !== Math.sign(d1)) return points[i - 1].x + (points[i].x - points[i - 1].x) * (d0 / (d0 - d1));
  }
  return null;
}

// Does this metric move with the sweep input? Flat metrics get a bar comparison instead of a line.
export function dependsOnSweep(spec: TradeoffSpec, inputs: Values, metric: string, options: string[]) {
  const s = spec.inputs.find((i) => i.sweep);
  if (!s) return false;
  return options.some((o) => evaluate(spec, o, { ...inputs, [s.id]: s.min })[metric] !== evaluate(spec, o, { ...inputs, [s.id]: s.max })[metric]);
}

const compact = (n: number, digits = 1) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : digits)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(digits)}k`;
  return `${Math.round(n)}`;
};

export function fmt(v: number, f: Format): string {
  if (!Number.isFinite(v)) return "—";
  if (v === 0) return f === "money" || f === "money-fine" ? "$0" : f === "mb" ? "0 MB" : f === "pct" ? "0%" : f === "ms" ? "0 ms" : f === "days" ? "0 days" : "0";
  switch (f) {
    case "money": return `${v < 0 ? "−" : ""}$${Math.abs(v) >= 1000 ? compact(Math.abs(v)) : Math.abs(v) >= 100 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(Math.abs(v) < 10 ? 2 : 0)}`;
    case "money-fine": return `$${v < 0.1 ? v.toFixed(4) : v < 1 ? v.toFixed(3) : v.toFixed(2)}`;
    case "int": return compact(v);
    case "dec": return v.toFixed(1);
    case "pct": return `${Math.round(v)}%`;
    case "ms": return v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`;
    case "days": return `${v.toFixed(v % 1 ? 1 : 0)} ${Math.abs(v) === 1 ? "day" : "days"}`;
    case "mb": return v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${v.toFixed(v < 10 ? 1 : 0)} MB`;
    case "per-min": return `${compact(v)}/min`;
    case "min": return `${v.toFixed(v % 1 ? 1 : 0)} min`;
  }
}

// Change from before to after, signed and judged by the metric's direction.
export function delta(before: number, after: number, m: TradeoffMetric) {
  const d = after - before;
  if (!Number.isFinite(before) && Number.isFinite(after)) return { text: "new", tone: "same" as const };
  if (!Number.isFinite(d)) return { text: "unavailable", tone: "same" as const };
  if (Math.abs(d) < 1e-9) return { text: "same", tone: "same" as const };
  const good = m.better === "lower" ? d < 0 : d > 0;
  const pct = before !== 0 ? Math.round((d / Math.abs(before)) * 100) : null;
  const abs = m.format === "pct" ? `${Math.round(Math.abs(d))} pts` : fmt(Math.abs(d), m.format);
  const rel = pct !== null && m.format !== "pct" && m.format !== "days" && Math.abs(pct) < 10000 ? ` (${d > 0 ? "+" : "−"}${Math.abs(pct)}%)` : "";
  return { text: `${d > 0 ? "+" : "−"}${abs}${rel}`, tone: good ? ("good" as const) : ("bad" as const) };
}

// Slider position ↔ value, so a log-scaled input (users: 100 to 1M) is easy to drag.
export const toPos = (i: TradeoffInput, v: number) => (i.scale === "log" ? (Math.log(v) - Math.log(i.min)) / (Math.log(i.max) - Math.log(i.min)) : (v - i.min) / (i.max - i.min));
export const fromPos = (i: TradeoffInput, p: number) => {
  const raw = i.scale === "log" ? Math.exp(Math.log(i.min) + (Math.log(i.max) - Math.log(i.min)) * p) : i.min + (i.max - i.min) * p;
  const step = i.scale === "log" ? Math.max(i.step, 10 ** Math.floor(Math.log10(raw)) / 10) : i.step;
  return Math.min(i.max, Math.max(i.min, Math.round(raw / step) * step));
};

// The next value along the track from v, at least `by` of the track away (negative: towards min),
// landing only on values the spec's step allows. Used for keyboard steps on a log-scaled slider.
export function nudge(i: TradeoffInput, v: number, by: number): number {
  const edge = Math.abs(by);
  for (let p = toPos(i, v) + by; p > -edge && p < 1 + edge; p += by) {
    const n = fromPos(i, Math.min(1, Math.max(0, p)));
    if (n !== v) return n;
  }
  return v;
}
