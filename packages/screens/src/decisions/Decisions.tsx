import { useEffect, useId, useState, type ReactNode } from "react";
import { Blocks, CalendarClock, ChevronDown, ChevronUp, Compass, GitFork, Scissors } from "lucide-react";
import type { HistoryEntry } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { TradeoffModel } from "@shiproom/catalog";
import { DecisionCard } from "./DecisionCard";
import { ImpactCard } from "./ImpactCard";

const kindIcon: Record<HistoryEntry["kind"], ReactNode> = {
  decision: <GitFork size={11} />,
  architecture: <Blocks size={11} />,
  scope: <Scissors size={11} />,
  deadline: <CalendarClock size={11} />,
  guard: <Compass size={11} />,
};

const kindLabel: Record<HistoryEntry["kind"], string> = {
  decision: "Decision",
  architecture: "Architecture",
  scope: "Scope",
  deadline: "Deadline",
  guard: "Architect stepped in",
};

export function Decisions() {
  const { mission: m, state } = useStore();
  useEffect(() => {
    if (state.focus?.kind === "decision") document.getElementById("decision-" + state.focus.value)?.focus();
  }, [state.focus]);
  const open = m.decisions.filter((d) => !m.answers[d.id]);
  const impacts = m.impacts.filter((x) => x.status === "pending" || x.status === "assessing");
  return (
    <div className="page">
      {open.length + impacts.length > 0 && (
        <>
          <div className="section-title">Open · {open.length + impacts.length}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
            {impacts.map((x) => <ImpactCard key={x.id} im={x} />)}
            {open.map((d) => <div key={d.id} id={"decision-" + d.id} tabIndex={-1}><DecisionCard d={d} /></div>)}
          </div>
        </>
      )}
      <div className="section-title">History</div>
      {m.history.length === 0 && <div className="faint">Nothing decided yet. Approving the plan is the first entry.</div>}
      <div className="timeline">
        {m.history.map(h => <HistoryCard key={m.meta.id + "/" + h.id} h={h} />)}
      </div>
    </div>
  );
}

function HistoryCard({ h }: { h: HistoryEntry }) {
  const { mission: m } = useStore();
  const decision = h.decisionId ? m.decisions.find(d => d.id === h.decisionId) : undefined;
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const action = expanded ? "Collapse decision impact" : "Expand decision impact";
  return (
    <div className="tl" id={h.decisionId ? "decision-" + h.decisionId : undefined} tabIndex={-1}>
      <span className="pin">{kindIcon[h.kind]}</span>
      <div className="card selectable">
        <div className="row">
          <span className={`chip ${h.kind === "guard" ? "amber" : h.kind === "architecture" ? "accent" : ""}`}>{kindLabel[h.kind]}</span>
          <span className="faint grow" style={{ fontSize: 12.5 }}>{h.date} · {h.by}</span>
          {h.result && <span className="faint" style={{ fontSize: 12.5 }}>{h.result}</span>}
          {decision?.model && <button type="button" className="inline-flex size-7 shrink-0 items-center justify-center rounded text-fg-2 hover:bg-surface-2"
            aria-expanded={expanded} aria-controls={panelId} aria-label={action + " for " + h.title}
            title={action} onClick={() => setExpanded(value => !value)}>
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>}
        </div>
        <div style={{ fontWeight: 620, marginTop: 6 }}>{h.title}</div>
        <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{h.summary}</div>
        {decision?.model && <div id={panelId} hidden={!expanded} className="mt-2">
          {h.assumptions && decision.model.inputs.length > 0 && <p className="muted">
            At approval · {decision.model.inputs.map(i => i.label + " " + h.assumptions![i.id]).join(" · ")}
          </p>}
          <TradeoffModel spec={decision.model} options={decision.options} initialInputs={h.assumptions} after={m.answers[decision.id]} />
        </div>}
      </div>
    </div>
  );
}
