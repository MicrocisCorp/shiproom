import { useState } from "react";
import { FolderGit2, Plus } from "lucide-react";
import type { MissionState } from "@shiproom/protocol";
import { useStore } from "../state/store";

function title(m: MissionState) {
  return m.sessionTitle ?? (m.sessionParent ? "New session" : "First session");
}

function status(m: MissionState) {
  if (m.archived) return "Archived";
  if (m.events.some(e => e.approval?.state === "waiting") || m.decisions.some(d => !m.answers[d.id]) || m.phase === "plan-review") return "Needs decision";
  if (m.hasRunningAgents) return "Running";
  return m.paused ? "Paused" : "Idle";
}

export function SessionList() {
  const { state, mission, dispatch } = useStore();
  const [showArchived, setShowArchived] = useState(false);
  return <div className="overflow-y-auto">
    {state.missions.filter(m => !m.sessionParent).map(root => {
      const rows = [root, ...state.missions.filter(m => m.sessionParent === root.meta.id)];
      const pending = state.sessionJobs?.includes(root.meta.id);
      return <section key={root.meta.id} aria-label={root.meta.name} className="mb-3">
        <div className="flex items-center gap-2 pl-2.5">
          <FolderGit2 size={14} /><strong className="min-w-0 flex-1 truncate text-xs" title={root.meta.repo}>{root.meta.name}</strong>
          <button className="btn sm ghost" aria-label={'New session in ' + root.meta.name} title="New session" disabled={pending}
            onClick={() => dispatch({ type: "create-session", project: root.meta.id, id: crypto.randomUUID() })}><Plus size={14}/></button>
        </div>
        {rows.filter(m => !m.archived || showArchived || m.meta.id === mission.meta.id).map(m =>
          <button key={m.meta.id} aria-current={m.meta.id === mission.meta.id ? "page" : undefined}
            className={'flex w-full items-center gap-2 rounded-lg py-1.5 pl-6 pr-2.5 text-left text-xs ' + (m.meta.id === mission.meta.id ? 'bg-line-strong' : 'hover:bg-line')}
            onClick={() => dispatch({ type: "select-mission", id: m.meta.id })}>
            <span className="min-w-0 flex-1 truncate">{title(m)}</span><span className="shrink-0 text-2xs text-fg-3">{status(m)}</span>
          </button>)}
      </section>;
    })}
    {state.missions.some(m => m.archived) && <button className="btn sm ghost" onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Hide archived" : "Show archived"}</button>}
  </div>;
}

export function SessionControls() {
  const { state, mission: m, dispatch } = useStore();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [showReview, setShowReview] = useState(false);
  const busy = state.sessionJobs?.includes(m.meta.id);
  const checkout = m.checkout;
  const review = m.sessionReview;
  return <section aria-label="Session controls" className="px-4 py-1">
    <div className="flex flex-wrap items-center gap-2">
      {editing ? <form onSubmit={e => { e.preventDefault(); if (name.trim()) dispatch({ type: "rename-session", title: name }); setEditing(false); }}>
        <input aria-label="Session title" autoFocus maxLength={120} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setEditing(false); }}/>
        <button className="btn sm">Save</button>
      </form> : <button className="btn sm ghost" onClick={() => { setName(title(m)); setEditing(true); }}>Rename</button>}
      <button className="btn sm ghost" disabled={!!m.hasRunningAgents || busy} onClick={() => dispatch({ type: "archive-session", archived: !m.archived })}>{m.archived ? "Restore session" : "Archive session"}</button>
      {m.sessionParent && !checkout && !m.archived && <button className="btn sm" disabled={busy || !!m.hasRunningAgents}
        onClick={() => dispatch({ type: "enable-session-coding" })}>Enable coding</button>}
      {checkout && <>
        <span className="text-xs text-fg-3" title={checkout.branch}>{checkout.baseBranch} · {checkout.baseCommit.slice(0, 8)}</span>
        <button className="btn sm" disabled={busy} onClick={() => { setShowReview(true); dispatch({ type: "review-session" }); }}>Review session changes</button>
      </>}
    </div>
    {showReview && checkout && review && <div className="my-2">
      <pre className="max-h-48 overflow-auto text-xs">{review.patch || "No changes since the starting commit."}</pre>
      {review.dirty && <p className="text-xs">Commit your changes in {m.meta.repo}, then refresh the review.</p>}
      {!!review.patch && <button className="btn sm" disabled={busy || review.dirty || m.hasRunningAgents} onClick={() => dispatch({ type: "integrate-session", head: review.head })}>Integrate into {checkout.baseBranch}</button>}
      <button className="btn sm ghost" onClick={() => setShowReview(false)}>Close review</button>
    </div>}
  </section>;
}
