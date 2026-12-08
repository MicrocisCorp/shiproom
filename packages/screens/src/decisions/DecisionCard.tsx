import { useState } from "react";
import { TriangleAlert, ArrowUp, Check, Clock, Hourglass, Layers, MessageSquare } from "lucide-react";
import type { Decision } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { Rich, TradeoffModel } from "@shiproom/catalog";

const kindLabel: Record<Decision["kind"], string> = {
  clarification: "Planning question",
  architecture: "Architecture change",
  scope: "Scope",
  product: "Product",
  deadline: "Deadline",
  security: "Security",
  review: "Review not met",
};

export function DecisionCard({ d }: { d: Decision }) {
  const { mission, dispatch } = useStore();
  const answered = mission.answers[d.id];
  const thread = mission.discussions[d.id] ?? [];
  const [assumptions, setAssumptions] = useState<Record<string, number>>();
  const [sel, setSel] = useState(d.recommended);
  const [discussing, setDiscussing] = useState(thread.length > 0);
  const [draft, setDraft] = useState("");

  if (answered) {
    const o = d.options.find((x) => x.id === answered)!;
    return (
      <div className="decided">
        <Check size={16} />
        <span className="grow">{d.title}: <b>{o.label}</b></span>
        <span style={{ fontWeight: 400, fontSize: 12.5 }}>{d.kind === "clarification" ? "Answered by you" : "Decided by you"}</span>
      </div>
    );
  }

  const consequential = ["architecture", "scope", "security", "deadline"].includes(d.kind);
  const ask = () => {
    const text = draft.trim();
    if (!text) return;
    dispatch({ type: "discuss", id: d.id, text });
    setDraft("");
  };

  return (
    <div className={`decision decision-card ${d.urgent || consequential ? "urgent" : ""}`}>
      <div className="row">
        <span className="chip">{consequential ? <TriangleAlert size={13} /> : <Layers size={11} />} {kindLabel[d.kind]}</span>
        <span className="grow" />
        <span className="faint text-2xs"><Clock size={11} style={{ verticalAlign: -1 }} /> waiting {d.waiting}</span>
      </div>
      <h3>{d.question}</h3>
      <p className="ctx selectable"><Rich text={d.context} /></p>
      {d.amendment && <dl className="mb-3 grid gap-1"><dt>Approved · {d.amendment.id}</dt><dd>{d.amendment.before}</dd><dt>Proposed</dt><dd>{d.amendment.after}</dd></dl>}
      <div className="options" role="radiogroup" aria-label={d.question}>
        {d.options.map((o) => (
          <button key={o.id} role="radio" aria-checked={sel === o.id} className={`option ${sel === o.id ? "sel" : ""}`} onClick={() => setSel(o.id)}>
            <span className="radio" />
            <span>
              <span className="o-title">{o.label}{o.id === d.recommended && <span className="rec">Recommended</span>}</span>
              <div className="o-line"><span className="o-detail">{o.detail}</span> {o.tradeoff}</div>
              {o.unknownImpact && <span className="mt-1 block text-xs text-fg-2"><strong>Unknown impact</strong> · {o.unknownImpact}</span>}
              {o.figures?.map((figure, i) => (
                <span key={i} className="mt-1 block text-xs text-fg-2">
                  <strong>{figure.metric} · {figure.value} {figure.unit}</strong> ({figure.kind}) · {figure.basis}
                </span>
              ))}
            </span>
          </button>
        ))}
      </div>
      {d.model && <TradeoffModel spec={d.model} options={d.options} after={sel} onInputs={setAssumptions} />}
      <div className="decision-meta">
        {d.supportedBy?.map((s) => <span key={s}>{s}</span>)}
        {d.blocks && <span><Hourglass size={11} style={{ verticalAlign: -1 }} /> Waiting on this choice · {d.blocks}</span>}
      </div>

      {discussing && (
        <div className="discuss">
          {thread.map((m, i) => (
            <div key={i} className={`dm ${m.who}`}><b>{m.who === "you" ? "You" : "Project Lead"}</b> {m.text}</div>
          ))}
          {thread.length > 0 && thread[thread.length - 1].who === "you" && <div className="dm orchestrator faint">The Project Lead is checking with the team…</div>}
          <div className="discuss-input">
            <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about this decision, e.g. why not key-value?" onKeyDown={(e) => { if (e.key === "Enter") ask(); }} aria-label="Ask about this decision" />
            <button className="send sm" aria-label="Ask" onClick={ask}><ArrowUp size={13} /></button>
          </div>
        </div>
      )}

      <div className="decision-foot">
        <button className="btn primary" onClick={() => dispatch({ type: "decide", id: d.id, option: sel, assumptions })}>Go with “{d.options.find((o) => o.id === sel)?.label}”</button>
        {!discussing && <button className="btn" onClick={() => setDiscussing(true)}><MessageSquare size={13} /> Discuss first</button>}
        <span className="grow" />
      </div>
    </div>
  );
}
