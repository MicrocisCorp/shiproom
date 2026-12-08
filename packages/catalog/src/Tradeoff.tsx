// The trade-off model on a decision: every perspective's number for "today" and for the option you
// are looking at, a chart of how the chosen metric moves as users grow, and the assumptions behind it,
// each one adjustable. Rendered from the agent's declarative spec (src/tradeoff.ts); no agent code runs.
import { useMemo, useState, type CSSProperties } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FunctionSquare, RotateCcw } from "lucide-react";
import { crossover, defaults, delta, dependsOnSweep, evaluate, fmt, fromPos, nudge, sweep, toPos, type TradeoffInput, type TradeoffSpec, type Values } from "@shiproom/tradeoff";

interface Opt { id: string; label: string }
// Round ticks on a log axis: 100, 1k, 10k… inside the range.
const decades = (min: number, max: number) => {
  const out: number[] = [];
  for (let e = Math.ceil(Math.log10(min)); 10 ** e <= max; e++) out.push(10 ** e);
  return out;
};

export function TradeoffModel({ spec, options, after, initialInputs, onInputs }: { spec: TradeoffSpec; options: Opt[]; after: string; initialInputs?: Values; onInputs?: (values: Values) => void }) {
  const [inputs, setInputs] = useState<Values>(() => ({ ...defaults(spec), ...initialInputs }));
  const changeInputs = (values: Values) => { setInputs(values); onInputs?.(values); };
  const [picked, setBefore] = useState(spec.baseline);
  // Never compare an option with itself: if you pick "today", compare it with the recommended or next option.
  const others = options.filter((o) => o.id !== after);
  const before = picked !== after ? picked : (others.find((o) => o.id !== spec.baseline) ?? others[0]).id;
  const [metric, setMetric] = useState(spec.focus ?? spec.metrics[0].id);
  const [formulas, setFormulas] = useState(false);
  const base = useMemo(() => defaults(spec), [spec]);
  // Measured before/after numbers (a finished change): no assumptions to play with, so just the numbers.
  const measuredOnly = spec.inputs.length === 0;
  const changed = spec.inputs.filter((i) => inputs[i.id] !== base[i.id]).length;
  const label = (id: string) => spec.short?.[id] ?? options.find((o) => o.id === id)?.label ?? id;

  const b = useMemo(() => evaluate(spec, before, inputs), [spec, before, inputs]);
  const a = useMemo(() => evaluate(spec, after, inputs), [spec, after, inputs]);
  // Pick the visible controls for this pair once. A slider crossing a tie must keep its place.
  const { rows, shownInputs } = useMemo(() => {
    const left = evaluate(spec, before, base), right = evaluate(spec, after, base);
    const differs = (x: number, y: number) => Math.abs(x - y) > 1e-9 || Number.isFinite(x) !== Number.isFinite(y);
    const limits = spec.inputs.map(input => [input.min, input.max].map(value => {
      const scenario = { ...base, [input.id]: value };
      return { a: evaluate(spec, before, scenario), b: evaluate(spec, after, scenario) };
    }));
    const rows = spec.metrics.filter(({id}) => differs(left[id], right[id]) ||
      limits.some(pair => pair.some(({a, b}) => differs(a[id], b[id]))));
    const shownInputs = spec.inputs.filter((_, index) => limits[index].some(({a, b}) =>
      rows.some(({id}) => differs(a[id], left[id]) || differs(b[id], right[id]))));
    return { rows, shownInputs };
  }, [spec, before, after, base]);
  const m = rows.find((x) => x.id === metric) ?? rows[0] ?? spec.metrics[0];
  const chartMetric = m.id;
  const sw = spec.inputs.find((i) => i.sweep);
  const pair = before === after ? [after] : [before, after];
  const moves = useMemo(() => m.chart !== "bar" && dependsOnSweep(spec, base, chartMetric, pair), [spec, base, chartMetric, before, after, m.chart]); // eslint-disable-line react-hooks/exhaustive-deps
  const points = useMemo(() => (moves ? sweep(spec, inputs, chartMetric, pair) : []), [moves, spec, inputs, chartMetric, before, after]); // eslint-disable-line react-hooks/exhaustive-deps
  const ys = points.flatMap((p) => pair.map((o) => p[o])).filter(Number.isFinite);
  const logY = ys.length > 0 && Math.min(...ys) > 0 && Math.max(...ys) / Math.min(...ys) > 100;
  const cross = moves && before !== after ? crossover(points, before, after) : null;

  return (
    <section className={measuredOnly ? "mt-2" : "mt-2 border-t border-line pt-2"} aria-label={measuredOnly ? "Measured before and after" : "Trade-offs"}>
      {others.length > 1 && <div className="mb-1.5 flex items-center gap-2 text-2xs text-fg-2">
        <span>Compared with</span>
        <select value={before} onChange={(e) => setBefore(e.target.value)} aria-label="Compare with"
          className="rounded-md border border-line-strong bg-surface px-1.5 py-0.5 text-2xs text-fg">
          {others.map((o) => <option key={o.id} value={o.id}>{o.id === spec.baseline ? `Today: ${o.label}` : o.label}</option>)}
        </select>
      </div>}

      {!measuredOnly && <div className="mb-1.5 flex items-start gap-3">
        <p className="m-0 min-w-0 flex-1 text-xs leading-[18px] text-fg">
        {spec.headline && before !== after && rows.some((x) => spec.headline!.includes(x.id)) && <>
          {spec.headline.filter((id) => rows.some((x) => x.id === id)).map((id, i, list) => {
            const x = spec.metrics.find((y) => y.id === id)!;
            const d = delta(b[id], a[id], x);
            return (
              <span key={id}>
                {i > 0 && (i === list.length - 1 ? " and " : ", ")}
                <span className={d.tone === "good" ? "text-ok" : d.tone === "bad" ? "text-risk" : "text-fg-2"}>{d.tone === "same" ? "no change" : d.text.replace(/ \(.*\)$/, "")}</span>{" "}
                <span className="text-fg-2">{/^(Claude|Codex|Gemini|UI|UX)\b/.test(x.label) ? x.label : x.label.charAt(0).toLowerCase() + x.label.slice(1)}</span>
              </span>
            );
          })}
          <span className="text-fg-2">.</span>
        </>}
        </p>
        <span className="flex shrink-0 items-center gap-1 text-2xs">
          {(
            <button style={{ visibility: changed ? "visible" : "hidden" }} onClick={() => changeInputs(base)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-accent hover:bg-accent-soft">
              <RotateCcw size={12} />Reset {changed}
            </button>
          )}
          <button onClick={() => setFormulas(!formulas)} aria-pressed={formulas} title={`How the ${spec.author} calculated these`}
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-surface-2 ${formulas ? "text-accent" : "text-fg-2"}`}>
            <FunctionSquare size={12} />Formulas
          </button>
        </span>
      </div>}
      {spec.basis && <p className="mb-1.5 mt-0 text-2xs text-fg-3">{spec.author} · {spec.basis}</p>}

      {rows.length === 0 ? <p className="text-2xs text-fg-3">The two options come out the same on every number.</p> : (<>
      <div className="max-w-full overflow-x-auto">
      <table className="tradeoff-table w-full table-fixed border-collapse tabular-nums">
        <colgroup><col style={{width:"18%"}}/><col style={{width:"32%"}}/><col style={{width:"16%"}}/><col style={{width:"16%"}}/><col style={{width:"18%"}}/></colgroup>
        <thead>
          <tr className="text-left text-2xs text-fg-3">
            <th className="py-0.5 pl-1.5 pr-2 font-normal">Perspective</th>
            <th className="py-0.5 pr-2 font-normal" />
            <th className="py-0.5 pr-2 text-right font-normal">{label(before)}</th>
            <th className="py-0.5 pr-2 text-right font-normal">{label(after)}</th>
            <th className="py-0.5 text-right font-normal">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => {
            const d = delta(b[x.id], a[x.id], x);
            const on = x.id === chartMetric;
            return (
              <tr key={x.id} onClick={() => setMetric(x.id)} aria-selected={on}
                className={`cursor-default border-t border-line ${on ? "bg-accent-soft" : "hover:bg-surface-2"}`}>
                <td className="py-[3px] pl-1.5 pr-2 align-top text-fg-3">{x.perspective}</td>
                <td className="py-[3px] pr-2 align-top text-fg">
                  {x.label}
                  {formulas && (
                    <span className="mt-0.5 block font-mono text-[12px] leading-snug text-fg-3">
                      {(x.formula["*"] ? [["", x.formula["*"]]] : pair.map((o) => [`${label(o)}: `, x.formula[o]])).map(([k, f]) => <span key={k} className="block">{k}{f}</span>)}
                    </span>
                  )}
                </td>
                <td title={fmt(b[x.id], x.format)} className="truncate py-[3px] pr-2 text-right align-top text-fg-2">{fmt(b[x.id], x.format)}</td>
                <td title={fmt(a[x.id], x.format)} className="truncate py-[3px] pr-2 text-right align-top text-fg">{fmt(a[x.id], x.format)}</td>
                <td title={d.text} className={`truncate py-[3px] pr-1.5 text-right align-top ${d.tone === "good" ? "text-ok" : d.tone === "bad" ? "text-risk" : "text-fg-3"}`}>{d.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>

      {!measuredOnly && <div className="mt-2 grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <figure className="m-0 min-w-0">
          <figcaption className="mb-1 flex flex-wrap items-baseline gap-x-2 text-2xs">
            <span className="text-fg">{m.label}</span>
            {moves && sw && <span className="text-fg-3">by {sw.label.toLowerCase()}</span>}
            <span className="ml-auto flex items-center gap-3 whitespace-nowrap text-2xs text-fg-2">
              <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-3 bg-fg-3" />{label(before)}</span>
              {before !== after && <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-3 bg-accent" />{label(after)}</span>}
            </span>
          </figcaption>
          {moves && sw && <div className="flex h-5 items-center justify-between gap-2 whitespace-nowrap text-2xs tabular-nums">
            <span className="text-fg-2">Now {fmt(inputs[sw.id], sw.format)}</span>
            {cross !== null && <span className="text-warn">Crosses at {fmt(cross, sw.format)}</span>}
          </div>}
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              {moves && sw ? (
                <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--ds-line)" vertical={false} />
                  <XAxis dataKey="x" type="number" scale={sw.scale === "log" ? "log" : "linear"} domain={[sw.min, sw.max]} allowDataOverflow ticks={sw.scale === "log" ? decades(sw.min, sw.max) : undefined}
                    tickFormatter={(v) => fmt(v, sw.format)} tick={{ fontSize: 12, fill: "var(--ds-fg-3)" }} stroke="var(--ds-line-strong)" tickLine={false} />
                  <YAxis scale={logY ? "log" : "auto"} domain={logY ? ["auto", "auto"] : [(min: number) => Math.min(0, min), "auto"]} allowDataOverflow tickFormatter={(v) => fmt(v, m.format)} tick={{ fontSize: 12, fill: "var(--ds-fg-3)" }} width={70} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v, k) => [fmt(Number(v), m.format), label(String(k))]} labelFormatter={(v) => `${fmt(Number(v), sw.format)} ${sw.label.toLowerCase()}`}
                    contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid var(--ds-line-strong)", background: "var(--ds-surface)" }} />
                  {cross !== null && <ReferenceLine x={cross} stroke="var(--ds-warn)" strokeDasharray="3 3" />}
                  <ReferenceLine x={inputs[sw.id]} stroke="var(--ds-fg-2)" />
                  <Line dataKey={before} stroke="var(--ds-fg-3)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
                  {before !== after && <Line dataKey={after} stroke="var(--ds-accent)" strokeWidth={2} dot={false} isAnimationActive={false} />}
                </LineChart>
              ) : (
                <BarChart data={pair.map((o) => ({ name: label(o), id: o, v: (o === after ? a : b)[chartMetric] }))} layout="vertical" margin={{ top: 8, right: 24, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--ds-line)" horizontal={false} />
                  <XAxis type="number" tickFormatter={(v) => fmt(v, m.format)} tick={{ fontSize: 12, fill: "var(--ds-fg-3)" }} stroke="var(--ds-line-strong)" tickLine={false} />
                  <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 12, fill: "var(--ds-fg-2)" }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => fmt(Number(v), m.format)} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid var(--ds-line-strong)", background: "var(--ds-surface)" }} cursor={{ fill: "var(--ds-surface-2)" }} />
                  <Bar dataKey="v" isAnimationActive={false} radius={[0, 4, 4, 0]} barSize={18}
                    shape={(p: { x?: number; y?: number; width?: number; height?: number; payload?: { id: string } }) => (
                      <rect x={p.x} y={p.y} width={Math.max(0, p.width ?? 0)} height={p.height} rx={4} fill={p.payload?.id === after ? "var(--ds-accent)" : "color-mix(in srgb, var(--ds-fg-3) 55%, transparent)"} />
                    )} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </figure>

        <div className="min-w-0">
          <div className="mb-1 text-2xs text-fg">Assumptions</div>
          <ul className="list-none">
            {shownInputs.map((i) => (
              <li key={i.id} className="py-[3px]">
                <label className="flex items-baseline gap-2 text-2xs">
                  <span className={`min-w-0 flex-1 truncate ${inputs[i.id] !== base[i.id] ? "text-accent" : "text-fg-2"}`} title={i.label}>{i.label}</span>
                  <span className="tabular-nums text-fg">{fmt(inputs[i.id], i.format)}</span>
                </label>
                <AssumptionSlider input={i} value={inputs[i.id]} onChange={(n) => changeInputs({ ...inputs, [i.id]: n })} />
              </li>
            ))}
          </ul>
        </div>
      </div>}
      </>)}
    </section>
  );
}

// One assumption from the agent's spec, drawn with the catalog's slider. The spec owns the range,
// step, scale and format; this only draws them. A linear input moves in the spec's own units, so the
// arrow keys step by exactly the step the agent chose. A log input moves along the log track, and the
// arrow keys jump 1% of it (10% with Page Up/Down) to the next value the spec's step allows.
function AssumptionSlider({ input: i, value, onChange }: { input: TradeoffInput; value: number; onChange: (v: number) => void }) {
  const fill = { "--fill": `${Math.min(1, Math.max(0, toPos(i, value))) * 100}%` } as CSSProperties;
  const common = { "aria-label": i.label, "aria-valuetext": fmt(value, i.format), style: fill, className: "tradeoff-range" };
  if (i.scale !== "log") {
    return <input type="range" {...common} min={i.min} max={i.max} step={i.step} value={value}
      onChange={(e) => onChange(Number(e.target.value))} />;
  }
  const keys: Record<string, number> = { ArrowRight: 0.01, ArrowUp: 0.01, ArrowLeft: -0.01, ArrowDown: -0.01, PageUp: 0.1, PageDown: -0.1 };
  return <input type="range" {...common} min={0} max={1000} step={1} value={Math.round(toPos(i, value) * 1000)}
    onChange={(e) => onChange(fromPos(i, Number(e.target.value) / 1000))}
    onKeyDown={(e) => { const d = keys[e.key]; if (d) { e.preventDefault(); onChange(nudge(i, value, d)); } }} />;
}
