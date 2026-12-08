import { useEffect, useRef, useState } from "react";
import { X, CircleGauge, Info, ListChecks, Maximize2, Minimize2, Pause, Play, Plus, GitBranch, Lock, PenLine, ScrollText, Settings2, ShieldCheck, Square } from "lucide-react";
import { permissionFor, tally } from "@shiproom/domain";
import { fmtHours, fmtUsd } from "../catches/words";
import { PERMISSION_NAME, providerIssue, type Role } from "@shiproom/protocol";
import { agentUsage, fmtTokens, usageNote } from "../parts/usage";
import { ProviderFix } from "../parts/ProviderFix";
import { BlockedTask } from "../parts/BlockedTask";
import { useStore } from "../state/store";
import { XTerm } from "@shiproom/catalog";
import { ModelSwitch } from "../parts/ModelSwitch";
import { markLinked } from "../shell/links";
import { Segmented } from "@shiproom/design";
import { PersonName, RoleAvatar, StatusChip } from "../parts/identity";

import { TerminalCommand } from "../parts/TerminalCommand";
import { terminalResume } from "./terminalResume";

type Filter = "all" | "active" | "attention";

// What this agent has caught in others' work so far: its row of the Catches tab, which the click opens.
// An agent that has caught nothing shows nothing.
function Caught({ title, className = "" }: { title: string; className?: string }) {
  const { mission, dispatch } = useStore();
  const a = tally(mission.catches ?? []).by.find((x) => x.who === title);
  if (!a) return null;
  const problems = a.count === 1 ? "1 problem" : `${a.count} problems`;
  return (
    <button className={`flex shrink-0 items-center gap-1 hover:text-fg ${className}`}
      title={`${problems} caught in others' work${a.estimated ? ` · about ${fmtHours(a.hours)} and ${fmtUsd(a.usd)} of rework avoided (the agent's estimate)` : ""}`}
      onClick={() => dispatch({ type: "view", view: "catches" })}>
      <ShieldCheck size={12} className="text-ok" />{a.count} caught{a.estimated > 0 && <span className="caught-sum"> · {fmtHours(a.hours)} · {fmtUsd(a.usd)}</span>}
    </button>
  );
}


function TerminalSession({ role }: { role: Role }) {
  const { mission, state } = useStore();
  const session = role.terminalSession;
  if (!session || session.provider !== role.provider) return null;
  const current = role.kind === "orchestrator" && state.runsTeam ? "read" : permissionFor(role.authority, mission.permission ?? "read");
  const levels = ["read", "ask", "auto", "full"];
  const permission = levels.indexOf(current) < levels.indexOf(session.permission) ? current : session.permission;
  const mode = role.kind === "orchestrator" || role.kind === "implementor" ? state.providerModes?.[session.provider] : undefined;
  const command = terminalResume({ ...session, codeMode: mode === "default" ? undefined : mode }, permission, window.shiproom?.platform === "win32", window.shiproom?.codexHome);
  if (!command) return null;
  return <details className="px-3 py-1.5 text-xs">
    <summary className="cursor-pointer text-fg-2">Continue in terminal</summary>
    <div className="mt-2 grid gap-1.5">
      <span>{session.provider === "claude" ? "Claude Code" : "Codex"} · {PERMISSION_NAME[permission]}</span>
      <TerminalCommand command={command} />
      <p className="text-fg-3">Pause the team before running this command. Terminal turns use your provider directly, outside the Briefing.</p>
    </div>
  </details>;
}

function AgentCard({ r, focus, setFocus }: { r: Role; focus: boolean; setFocus: (id: string | null) => void }) {
  const { mission, dispatch, toast } = useStore();
  const termRef = useRef<HTMLDivElement>(null);
  useEffect(() => { termRef.current?.scrollTo({ top: termRef.current.scrollHeight }); }, [r.terminal.length]);
  const { providers, scripted } = useStore().state;
  const blocked = mission.milestones.flatMap(ms => ms.tasks).find(t => t.state === "blocked" && !t.waitsOn && r.task === `Blocked on ${t.id}` && t.owner === r.title);
  const status = mission.paused ? "stopped" : r.status;
  return (
    <article id={`agent-${r.id}`} className={`card agent agent-state-${status}`} style={focus ? { minHeight: 0, height: "100%" } : undefined}>
      <header className="agent-head">
        <RoleAvatar role={{ id: r.templateId ?? r.id, kind: r.kind, name: r.name }} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row min-w-0 overflow-hidden whitespace-nowrap" style={{ gap: 8 }}>
            <PersonName name={r.name} title={r.title} /><ModelSwitch role={r} />
            <span className="row text-2xs text-fg-3" style={{ gap: 4 }} title={r.authority === "worktree" ? "Edits its worktree" : "Read-only"}>{r.authority === "worktree" ? <><PenLine size={11} /><span className="perm-text"> Edits its worktree</span></> : <><Lock size={11} /><span className="perm-text"> {r.authority === "talk" ? "No code edits" : "Read-only"}</span></>}</span>
          </div>
        </div>
        {r.terminalSession?.codeMode && <span className="text-2xs text-fg-3" title="Code mode setting at last session start">Code mode {r.terminalSession.codeMode}</span>}
        <StatusChip status={status} />
        <button className="btn ghost sm icon-btn" aria-label="Rules and checklist" title="Rules and checklist" onClick={() => dispatch({ type: "sheet", sheet: { kind: "agent", roleId: r.id } })}><Settings2 size={13} /></button>
        <button className="btn ghost sm icon-btn" aria-label={focus ? "Exit focus" : "Focus"} onClick={() => setFocus(focus ? null : r.id)}>{focus ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
        <div className="agent-meta flex min-w-0 items-center gap-3 overflow-hidden whitespace-nowrap text-2xs text-fg-3">
          <button className="flex min-w-[150px] shrink items-center gap-1 overflow-hidden hover:text-fg" title="Rules and checklist" onClick={() => dispatch({ type: "sheet", sheet: { kind: "agent", roleId: r.id } })}>
            <ScrollText size={11} className="shrink-0" />{r.rules.length} rules · <ListChecks size={11} className="shrink-0" />{r.checks.length} checks · <span className="truncate">{r.trigger}</span>
          </button>
          {(() => { const u = agentUsage(r, scripted); return (
            <button className="flex shrink-0 items-center gap-1 hover:text-fg" title={u.share !== null ? `${u.tokens.toLocaleString()} tokens on this project · about ${Math.round(u.share * 100)}% of the ${r.provider} plan window (estimate)` : `${u.tokens.toLocaleString()} tokens on this project, as its tool reported them`} onClick={() => dispatch({ type: "view", view: "settings", section: "providers" })}>
              <CircleGauge size={12} />{fmtTokens(u.tokens)} tokens{u.share !== null ? ` · ${usageNote(u)} of plan` : usageNote(u) ? ` · ${usageNote(u)}` : ""}
            </button>); })()}
          <Caught title={r.title} />
          {r.branch && <span className="branch row min-w-0" style={{ gap: 4 }} title={r.branch}><GitBranch size={11} className="shrink-0" /><span className="truncate">{r.branch}</span></span>}
        </div>
      </header>
      {providerIssue(mission && providers.find((p) => p.id === r.provider)) && (
        <div className="flex items-center gap-2 border-b border-line bg-warn-soft px-3 py-1.5 text-xs">
          <ProviderFix p={providers.find((p) => p.id === r.provider)!} />
          <span className="text-fg-3">or switch this agent to another model above.</span>
        </div>
      )}
      <div className="term !p-0" ref={termRef} aria-label={`${r.title} terminal`}>
        <XTerm lines={status === "stopped" ? [...r.terminal, { t: "dim", s: "— paused —" }] : r.terminal} live={status === "working" || status === "reviewing"}  />
      </div>
      {!scripted && <TerminalSession role={r} />}
      {blocked && <BlockedTask task={blocked} />}
      <footer className="agent-foot">
        <span className="task grow">{r.task}</span>
        {!blocked && r.kind !== "orchestrator" && <button className="btn sm" title="Agents take instructions only from the Project Lead, after it checks the impact with you" onClick={() => dispatch({ type: "compose", text: `About the ${r.title} (${r.task.split(" ")[0]}): ` })}>Ask the Project Lead</button>}
        <span className="faint">{r.elapsed} · {r.turns} turns</span>
        {scripted ? (
          <>
            <button className="btn ghost sm" onClick={() => { dispatch({ type: "agent-pause", roleId: r.id }); toast(r.status === "stopped" ? `${r.title} resumed.` : `${r.title} paused at its next safe point.`, r.status === "stopped" ? "resume" : "pause"); }}>
              {r.status === "stopped" ? <><Play size={12} /> Resume</> : <><Pause size={12} /> Pause</>}
            </button>
          </>
        ) : r.status === "working" && (
          // A real agent is stopped in the middle of what it is doing: there is nothing to pause while it rests.
          <button className="btn ghost sm" onClick={() => dispatch({ type: "agent-pause", roleId: r.id })}><Square size={11} /> Stop</button>
        )}
      </footer>
    </article>
  );
}

// The Project Lead runs the team and talks with you in the Briefing, so it sits above the working agents.
function LeadRow({ r }: { r: Role }) {
  const { dispatch } = useStore();
  return (
    <div className="card mx-5 mt-3.5 flex items-center gap-3 px-3.5 py-2.5" id={`agent-${r.id}`}>
      <RoleAvatar role={{ id: r.templateId ?? r.id, kind: r.kind }} />
      <div className="min-w-0 flex-1">
        <div className="row" style={{ gap: 8 }}><PersonName name={r.name} title={r.title} /><ModelSwitch role={r} /></div>
        <div className="text-xs text-fg-3">Runs the team and talks with you in the Briefing · checks every agent, the plan and the deadline every 20 s</div>
      </div>
      <Caught title={r.title} className="text-xs text-fg-3" />
      <button className="btn sm" onClick={() => dispatch({ type: "view", view: "briefing" })}>Open Briefing</button>
      <button className="btn sm" onClick={() => dispatch({ type: "sheet", sheet: { kind: "agent", roleId: r.id } })}><Settings2 size={12} /> {r.rules.length} rules · {r.checks.length} checks</button>
    </div>
  );
}

export function Agents() {
  const { state, mission, dispatch } = useStore();
  const pm = mission.team.find((r) => r.kind === "orchestrator");
  const builder = mission.team.find((r) => r.kind === "implementor");
  const shared = builder ? mission.team.filter((r) => (r.kind === "reviewer" || r.kind === "lead") && r.provider === builder.provider) : [];
  // The Project Lead runs the team and talks with you in the Briefing; this tab is for the agents doing the work.
  // With real agents the Project Lead is the one at work, so its terminal is here with the others.
  const team = state.scripted ? mission.team.filter((r) => r.kind !== "orchestrator") : mission.team;
  const [filter, setFilter] = useState<Filter>("all");
  const [focus, setFocus] = useState<string | null>(null);
  const [hideAdvice, setHideAdvice] = useState(false);
  // Arriving from "Agent" anywhere: show all, scroll to that agent and highlight it.
  useEffect(() => {
    const f = state.focus;
    if (!f || f.kind !== "agent" || Date.now() - f.at > 2000) return;
    setFilter("all");
    setFocus(null);
    setTimeout(() => {
      const el = document.getElementById(`agent-${f.value}`);
      if (!el) return;
      markLinked(el);
    }, 60);
  }, [state.focus]);
  const shown = team.filter((r) =>
    focus ? r.id === focus :
    filter === "all" ? true :
    filter === "active" ? r.status === "working" || r.status === "reviewing" :
    r.status === "waiting" || r.status === "blocked" || r.status === "stopped");

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="view-toolbar">
        {focus ? (
          <button className="btn sm" onClick={() => setFocus(null)}><Minimize2 size={12} /> All agents</button>
        ) : (
          <Segmented<Filter> value={filter} onChange={setFilter} options={[{ id: "all", label: `All ${team.length}` }, { id: "active", label: "Active" }, { id: "attention", label: "Waiting" }]} />
        )}
        <span className="grow" />
        {/* An agent that would never run is not offered. */}
        {state.runsTeam && <button className="btn primary sm" onClick={() => dispatch({ type: "sheet", sheet: { kind: "add-agent" } })}><Plus size={13} /> Add agent</button>}
      </div>
      {!focus && pm && state.scripted && <LeadRow r={pm} />}
      <div className={`agents ${focus ? "focus" : ""}`} style={{ flex: 1, overflow: "auto" }}>
        {shown.map((r) => <AgentCard key={r.id} r={r} focus={focus === r.id} setFocus={setFocus} />)}
        {shown.length === 0 && <div className="empty"><b>No agents here.</b><span>Switch to All to see the whole team.</span></div>}
        {!focus && shared.length > 0 && !hideAdvice && (
          <div className="col-span-full flex items-center gap-2 rounded-lg bg-warn-soft px-3 py-2 text-xs text-fg-2">
            <Info size={13} className="shrink-0 text-warn" />
            <span className="grow">
              {shared.map((r, i) => <span key={r.id}>{i > 0 && (i === shared.length - 1 ? " and " : ", ")}<button className="text-fg underline decoration-current/30 underline-offset-2 hover:decoration-current" onClick={() => dispatch({ type: "sheet", sheet: { kind: "agent", roleId: r.id } })}>{r.title}</button></span>)}
              {" "}{shared.length === 1 ? "uses" : "use"} the same provider as the {builder?.title}. Models from the same provider may share blind spots, such as overlooking the same edge case. Consider a reviewer from another provider.
            </span>
            <button className="text-fg-3 hover:text-fg" aria-label="Dismiss" onClick={() => setHideAdvice(true)}><X size={13} /></button>
          </div>
        )}
      </div>
    </div>
  );
}
