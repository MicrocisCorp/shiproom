import React, { useEffect, useState } from "react";
import { ArrowRight, FileDiff, FolderTree, GitBranch, Maximize2, SquareTerminal, X } from "lucide-react";
import type { ChangeKind, ChangeRecord, Screen, Visual } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { TradeoffModel, Rich, Diagram } from "@shiproom/catalog";
import { useOpen } from "../shell/links";
import { Segmented } from "@shiproom/design";
import { ModelBadge, RoleAvatar } from "../parts/identity";

const kindLabel: Record<ChangeKind, string> = { ui: "UI", flow: "Flow", architecture: "Architecture", stack: "Tech stack", behaviour: "Behaviour" };
const statusChip: Record<ChangeRecord["status"], string> = { merged: "green", "in review": "accent", "in progress": "amber", decided: "" };

type Filter = "all" | ChangeKind;
type Mode = "split" | "before" | "after";

export function WhatChanged() {
  const { mission: m } = useStore();
  const [filter, setFilter] = useState<Filter>("all");
  const [mode, setMode] = useState<Mode>("split");
  const [zoom, setZoom] = useState<{ c: ChangeRecord; side: "before" | "after" | "split" } | null>(null);
  if (m.changes.length === 0) return null;
  const kinds = (Object.keys(kindLabel) as ChangeKind[]).filter((k) => m.changes.some((c) => c.kind === k));
  const shown = m.changes.filter((c) => filter === "all" || c.kind === filter);

  return (
    <div id="what-changed">
      <div className="row wc-head">
        <div className="section-title grow" style={{ margin: 0 }}>What changed · {m.changes.length}</div>
        <Segmented<Filter> value={filter} onChange={setFilter} options={[{ id: "all", label: "All" }, ...kinds.map((k) => ({ id: k, label: `${kindLabel[k]} ${m.changes.filter((c) => c.kind === k).length}` }))]} />
        <Segmented<Mode> value={mode} onChange={setMode} options={[{ id: "split", label: "Side by side" }, { id: "before", label: "Before" }, { id: "after", label: "After" }]} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {shown.map((c) => <ChangeCard key={c.id} c={c} mode={mode} onZoom={(side) => setZoom({ c, side })} />)}
      </div>
      {zoom && <Lightbox c={zoom.c} side={zoom.side} onClose={() => setZoom(null)} />}
    </div>
  );
}

// A change as it appears in the Briefing stream: owns its view mode and its large viewer.
export function ChangeEntry({ c }: { c: ChangeRecord }) {
  const [mode, setMode] = useState<Mode>("split");
  const [zoom, setZoom] = useState<"before" | "after" | "split" | null>(null);
  return (
    <>
      <ChangeCard c={c} mode={mode} onZoom={setZoom} modeControl={<Segmented<Mode> value={mode} onChange={setMode} options={[{ id: "split", label: "Side by side" }, { id: "before", label: "Before" }, { id: "after", label: "After" }]} />} />
      {zoom && <Lightbox c={c} side={zoom} onClose={() => setZoom(null)} />}
    </>
  );
}

function ChangeCard({ c, mode, onZoom, modeControl }: { c: ChangeRecord; mode: Mode; onZoom: (side: "before" | "after" | "split") => void; modeControl?: React.ReactNode }) {
  const { mission, dispatch } = useStore();
  const open = useOpen();
  const person = mission.team.find((r) => r.id === c.agentId);
  return (
    <article className="card change-card" id={c.id}>
      <div className="row" style={{ gap: 8 }}>
        <span className="chip accent">{kindLabel[c.kind]}</span>
        {c.branch.startsWith("shiproom/") && c.status !== "decided" ? <button className={`chip link ${statusChip[c.status]}`} onClick={() => open(`branch:${c.branch}`)}>{c.status.replace(/^\w/, (x) => x.toUpperCase())} →</button> : <span className={`chip ${statusChip[c.status]}`}>{c.status === "decided" ? "Decided" : c.status.replace(/^\w/, (x) => x.toUpperCase())}</span>}
        {c.adr && <button className="chip link" onClick={() => dispatch({ type: "view", view: "decisions" })}>{c.adr} →</button>}
        <span className="grow" />
        {modeControl}
      </div>
      <h3 className="cc-title">{c.title}</h3>
      <p className="muted selectable" style={{ margin: "0 0 12px" }}><Rich text={c.summary} /></p>

      <div className={`compare ${mode}`}>
        {mode !== "after" && <Pane label="Before" v={c.before} onZoom={() => onZoom("before")} />}
        {mode === "split" && <div className="compare-arrow"><ArrowRight size={18} /></div>}
        {mode !== "before" && <Pane label="After" v={c.after} after onZoom={() => onZoom("after")} />}
      </div>

      {c.measured.metrics.length > 0 && <TradeoffModel spec={c.measured} options={[{ id: "before", label: "Before" }, { id: "after", label: "After" }]} after="after" />}

      <div className="prov">
        <div className="prov-who">
          <RoleAvatar role={{ id: person?.templateId ?? c.agentId, kind: c.agentKind, name: person?.name }} size="sm" />
          <div>
            <div className="row" style={{ gap: 6 }}><b>{person ? person.title : c.agent}</b><ModelBadge provider={/^(astra|gpt-|codex)/.test(c.model) ? "codex" : c.model.startsWith("gemini") ? "gemini" : person?.provider ?? "claude"} model={c.model} /></div>
            <div className="faint" style={{ fontSize: 12.5 }}>{c.task}</div>
          </div>
        </div>
        <div className="prov-meta">
          <span className="row" title="Branch"><GitBranch size={11} /> {c.branch.startsWith("shiproom/") ? <Rich text={c.branch} /> : <span className="branch">{c.branch}</span>}</span>
          <span className="row" title="Worktree"><FolderTree size={11} /> {c.worktree.startsWith("~") ? <Rich text={c.worktree} /> : <span className="branch">{c.worktree}</span>}</span>
          <span className="faint"><Rich text={c.reviewedBy.join(" · ")} /></span>
        </div>
        <div className="prov-actions">
          <button className="btn sm" onClick={() => open(c.branch.startsWith("shiproom/") ? `branch:${c.branch}` : "view:changes")}><FileDiff size={12} /> Diff</button>
          <button className="btn sm" disabled={!person} onClick={() => person && dispatch({ type: "focus", kind: "agent", value: person.id, view: "agents" })}><SquareTerminal size={12} /> Agent</button>
          {c.worktree && c.worktree !== "—" && <button className="btn sm" onClick={() => open(`worktree:${c.worktree}`)}><FolderTree size={12} /> Worktree</button>}
        </div>
      </div>
    </article>
  );
}

function Pane({ label, v, after, onZoom }: { label: string; v: Visual; after?: boolean; onZoom: () => void }) {
  return (
    <div className={`pane ${after ? "after" : "before"}`} role="button" tabIndex={0} onClick={onZoom} onKeyDown={(e) => { if (e.key === "Enter") onZoom(); }} title="Click to view large">
      <div className="pane-label row"><span className="grow">{label}</span><Maximize2 size={11} className="zoom-hint" /></div>
      <div className="pane-body">
        <VisualView v={v} />
      </div>
      <div className="pane-cap">{v.caption}</div>
    </div>
  );
}

function VisualView({ v, big }: { v: Visual; big?: boolean }) {
  return (
    <>
        {v.type === "phone" && <Shot screen={v.screen} big={big} />}
        {v.type === "mermaid" && <Diagram source={v.source} className={big ? "big" : ""} />}
        {v.type === "stack" && <div className="stack">{v.items.map((i) => <span key={i.label} className={`stack-item ${i.state ?? ""}`}>{i.state === "added" ? "+ " : i.state === "removed" ? "− " : ""}{i.label}</span>)}</div>}
    </>
  );
}

// Real captures from the running app (here: rendered mock screens). Agents attach these as verification evidence.
function Shot({ screen, big }: { screen: Screen; big?: boolean }) {
  return <img className={`shot ${big ? "big" : ""}`} src={`./shots/${screen}.png`} alt={`Screenshot: ${screen}`} draggable={false} />;
}

function Lightbox({ c, side, onClose }: { c: ChangeRecord; side: "before" | "after" | "split"; onClose: () => void }) {
  const { mission } = useStore();
  const person = mission.team.find((r) => r.id === c.agentId);
  const [view, setView] = useState<"before" | "after" | "split">(side === "split" ? "split" : side);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") setView("before");
      if (e.key === "ArrowRight") setView("after");
      if (e.key === " ") { e.preventDefault(); setView((v) => (v === "split" ? "before" : "split")); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const panel = (label: string, v: Visual, after?: boolean) => (
    <figure className={`lb-fig ${after ? "after" : ""}`}>
      <figcaption><b>{label}</b> · {v.caption}</figcaption>
      <div className="lb-body"><VisualView v={v} big /></div>
    </figure>
  );
  return (
    <div className="lightbox" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="lb-top">
        <div className="grow"><div className="lb-title">{c.title}</div><div className="lb-sub">{person ? person.title : c.agent} · {c.task} · <span className="branch">{c.branch}</span></div></div>
        <Segmented<"before" | "after" | "split"> value={view} onChange={setView} options={[{ id: "before", label: "Before ←" }, { id: "split", label: "Side by side" }, { id: "after", label: "After →" }]} />
        <button className="lb-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <div className={`lb-stage ${view}`}>
        {view !== "after" && panel("Before", c.before)}
        {view !== "before" && panel("After", c.after, true)}
      </div>
      <div className="lb-hint">← → switch · Space side by side · Esc close</div>
    </div>
  );
}



