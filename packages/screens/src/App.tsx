import { SessionList, SessionControls } from "./shell/Sessions";
import { Feedback } from "./settings/Feedback";
import { UpgradePrompt } from "./settings/Subscription";
import { ConnectCli } from "./settings/ConnectCli";
import type { MissionState } from "@shiproom/protocol";
import { useState, useEffect, useEffectEvent, useRef, type CSSProperties, type ReactNode } from "react";
import { Users, Trash2, RotateCcw, Plug, Info, Zap, Cpu, SlidersHorizontal, Shield, Mic, CalendarCheck, Check, ClipboardCheck, OctagonAlert, PencilRuler, TriangleAlert, ChevronLeft, ChevronRight, CircleDot, ClipboardPen, MessageCircle, Pause, Play, FolderOpen, Settings as SettingsIcon, Phone, CalendarClock, FolderGit2, PanelLeft, PanelRight, Hand } from "lucide-react";
import type { View } from "@shiproom/protocol";
import { useStore, type ToastKind } from "./state/store";
import { talking, talkingWord } from "./parts/standing";
import { useOpen } from "./shell/links";
import { PaneEdge, usePaneOpen, usePaneWidth, type PaneSize } from "./shell/panes";
import { OpenLink } from "@shiproom/catalog";
import { Briefing } from "./briefing/Stream";
import { renderTeamOverview } from "./briefing/Pulse";
import { Agents } from "./team/Agents";
import { Changes } from "./changes/Changes";
import { Plan } from "./plan/Plan";
import { Decisions } from "./decisions/Decisions";
import { Catches } from "./catches/Catches";
import { Settings } from "./settings/Settings";
import { Onboarding } from "./setup/Onboarding";
import { AddAgentSheet } from "./team/AddAgent";
import { AgentEditorSheet, TemplateEditorSheet } from "./team/AgentEditor";
import { AddCliSheet, CallOverlay } from "./settings/Sheets";
import { openFolder, onboarded, type FolderScan, type OpenMode } from "./host/folder";
import { openerFor } from "./host/open";

// `team` marks what only a whole team produces: changes to review, a plan, decisions, catches. An engine
// that runs the Project Lead alone never fills them, so there they are not shown.
const tabs: { id: View; label: string; team?: true }[] = [
  { id: "briefing", label: "Briefing" },
  { id: "agents", label: "Team" },
  { id: "changes", label: "Changes", team: true },
  { id: "plan", label: "Plan and Specs", team: true },
  { id: "decisions", label: "Decisions", team: true },
  { id: "catches", label: "Catches", team: true },
];

export const healthChip = {
  "on-track": { cls: "green", label: "On track" },
  "at-risk": { cls: "amber", label: "At risk" },
  "off-track": { cls: "red", label: "Off track" },
  paused: { cls: "", label: "Planning" },
  done: { cls: "", label: "Shipped" },
} as const;

const toastIcons = { info: Info, success: Check, warning: TriangleAlert, error: OctagonAlert, speed: Zap, model: Cpu, reasoning: SlidersHorizontal, permission: Shield, pause: Pause, resume: Play, dictation: Mic, team: Users, remove: Trash2, retry: RotateCcw, provider: Plug } satisfies Record<ToastKind, typeof Info>;

// The project list: as wide as the owner drags it, within reason, and it can be closed altogether.
const PROJECTS: PaneSize = { initial: 248, min: 200, max: 420 };
const TEAM_OVERVIEW: PaneSize = { initial: 340, min: 280, max: 560 };

// How many things are waiting for the owner: an agent's question, open decisions, changes to confirm, and a proposal to approve.
const asking = (m: MissionState) => m.events.filter((e) => e.approval?.state === "waiting").length;
const openCount = (m: MissionState) => asking(m) + m.decisions.filter((d) => !m.answers[d.id]).length + m.impacts.filter((x) => x.status === "pending").length + (m.phase === "plan-review" ? 1 : 0);

// The whole interface. Every link in agent-written text opens through the one opener, provided here.
export function App({ updateControl }: { updateControl?: ReactNode } = {}) {
  return <OpenLink value={useOpen()}><Shell updateControl={updateControl} /><UpgradePrompt /></OpenLink>;
}

function Shell({ updateControl }: { updateControl?: ReactNode }) {
  const { state, mission, dispatch, toast } = useStore();
  const { view, sheet, setup } = state;
  const needsYou = mission ? openCount(mission) : 0;
  const shown = state.runsTeam ? tabs : tabs.filter((t) => !t.team);
  // A link or a restored window can name a tab that is not shown here: the Briefing stands in for it.
  const at = view === "settings" || shown.some((t) => t.id === view) ? view : "briefing";
  const [feedback, setFeedback] = useState(false);
  const [sideOpen, setSideOpen] = usePaneOpen("projects");
  const [railOpen, setRailOpen] = usePaneOpen("rail");
  const [railWidth, setRailWidth] = usePaneWidth("rail", TEAM_OVERVIEW);
  const [sideWidth, setSideWidth] = usePaneWidth("projects", PROJECTS);

  const [folder, setFolder] = useState<FolderScan | null>(null);
  const [opening, setOpening] = useState<OpenMode | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const picking = useRef(false);
  const nativeOpen = window.shiproom?.onOpenFolderRequested;

  const chooseFolder = async (mode: OpenMode, fromMenu = false) => {
    if (picking.current) return;
    picking.current = true;
    setOpening(mode);
    setFolderError(null);
    const result = await openFolder(mode);
    picking.current = false;
    setOpening(null);
    if (!result.ok) {
      if (result.reason === "cancelled") return;
      const message = result.reason === "no-access"
        ? `Shiproom doesn't have permission to read ${result.path}. Allow access to the folder, then open it again.`
        : "That folder couldn't be read. Check that it still exists, then open it again.";
      if (fromMenu) toast(message, "error");
      else setFolderError(message);
      return;
    }
    const selected = result.folder;
    const root = state.missions.find(m => !m.sessionParent && (m.meta.repo === selected.display || m.meta.repo === selected.path));
    setFeedback(false);
    if (root) {
      onboarded.set(true);
      dispatch({ type: "setup", mode: null });
      dispatch({ type: "select-mission", id: mission?.sessionParent === root.meta.id ? mission.meta.id : root.meta.id });
      return;
    }
    setFolder(selected);
    dispatch({ type: "setup", mode: setup ?? "new-project" });
  };
  const fromFileMenu = useEffectEvent(() => { void chooseFolder("existing", true); });
  useEffect(() => nativeOpen?.(() => fromFileMenu()), [nativeOpen]);
  useEffect(() => {
    if (!setup) { setFolder(null); setFolderError(null); }
  }, [setup]);
  const folderSetup = { folder, opening, problem: folderError, onOpen: chooseFolder };

  useEffect(() => {
    // Chromium can match :focus-visible on a native select even when a mouse opened it.
    const root = document.documentElement;
    const pointer = () => { root.dataset.pointerFocus = "true"; };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Tab" || event.key.startsWith("Arrow")) delete root.dataset.pointerFocus;
    };
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", keyboard, true);
      delete root.dataset.pointerFocus;
    };
  }, []);

  useEffect(() => {
    if (!state.toast) return;
    // Long enough to read: a longer message stays up longer.
    const t = setTimeout(() => dispatch({ type: "toast", text: null }), Math.max(3200, state.toast.text.length * 65));
    return () => clearTimeout(t);
  }, [state.toast, dispatch]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (!nativeOpen && e.key === "o") { e.preventDefault(); fromFileMenu(); return; }
      if (setup) return;
      const n = Number(e.key);
      if (n >= 1 && n <= shown.length) { dispatch({ type: "view", view: shown[n - 1].id }); e.preventDefault(); }
      if (e.key === ",") { dispatch({ type: "view", view: "settings" }); e.preventDefault(); }
      if (e.key === "b") { setSideOpen((open) => !open); e.preventDefault(); }
      if (e.key === "[") { history.back(); e.preventDefault(); }
      if (e.key === "]") { history.forward(); e.preventDefault(); }
    };
    // Mouse back and forward buttons.
    const onMouse = (e: MouseEvent) => { if (e.button === 3) { history.back(); e.preventDefault(); } if (e.button === 4) { history.forward(); e.preventDefault(); } };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mouseup", onMouse); };
  }, [dispatch, setup, shown, setSideOpen, nativeOpen]);

  const ToastIcon = state.toast && toastIcons[state.toast.kind];
  const overlays = (
    <>
      {feedback && <Feedback onClose={() => setFeedback(false)} onSent={() => { setFeedback(false); toast("Report sent to the Shiproom team.", "success"); }} />}
      {sheet?.kind === "add-cli" && (state.scripted ? <AddCliSheet /> : <ConnectCli initial={sheet.provider} />)}
      <div className="toast-region" role="status" aria-atomic="true">
        {state.toast && ToastIcon && <div className="toast" data-kind={state.toast.kind} title={state.toast.text}>
          <ToastIcon size={13} aria-hidden="true" /><span>{state.toast.text}</span>
        </div>}
      </div>
    </>
  );
  // The first run stands in for the app: nothing behind it to look at or run until it is done. With no
  // project yet there is nothing else to show.
  if (setup === "first-run" || !mission) return <><Onboarding firstRun {...folderSetup} />{overlays}</>;
  const overview = at === "briefing" && state.runsTeam ? renderTeamOverview(mission, state.scripted, needsYou) : null;

  return (
    <>
    <div className={`app ${sideOpen ? "" : "side-closed"}`} inert={setup ? true : undefined} style={{ "--side-w": `${sideWidth}px` } as CSSProperties}>
      {/* Beside the window's own buttons, where Codex and Claude put theirs, so it is in one place open or closed. */}
      <button className="side-toggle" onClick={() => setSideOpen(!sideOpen)} aria-expanded={sideOpen} aria-controls="projects"
        aria-label={sideOpen ? "Close the project list" : "Open the project list"} title={`${sideOpen ? "Close" : "Open"} the project list (⌘B)`}>
        <PanelLeft size={16} />
      </button>
      <aside className="sidebar" id="projects" inert={sideOpen ? undefined : true}>
        <div className="side-label">
          Projects
        </div>
        {state.sessionsEnabled ? <SessionList /> : (["active", "finished"] as const).map((group) => {
          const list = state.missions.filter((m) => (m.meta.health === "done") === (group === "finished"));
          if (!list.length) return null;
          return (
            <div key={group} className="mb-2">
              {group === "finished" && <div className="px-2.5 pb-1 pt-2 text-2xs text-fg-3">Finished</div>}
              {list.map((m) => {
                const st = projectStatus(m, state);
                const count = openCount(m);
                const on = m.meta.id === mission.meta.id && view !== "settings";
                return (
                  <button key={m.meta.id} onClick={() => dispatch({ type: "select-mission", id: m.meta.id })} title={m.meta.goal || undefined}
                    className={`mb-0.5 flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left ${on ? "bg-line-strong" : "hover:bg-line"}`}>
                    <FolderGit2 size={14} className="mt-[3px] shrink-0 text-fg-3" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-fg">{m.meta.name}</span>
                      <span className="block truncate font-mono text-[12px] text-fg-3">{m.meta.repo}</span>
                      <span className="mt-0.5 flex items-center gap-1 text-2xs">
                        <span className={`inline-flex min-w-0 items-center gap-1 truncate ${st.cls}`}>{st.icon}{st.label}</span>
                        {count > 0 && m.phase !== "plan-review" && !asking(m) && <span className="ml-auto shrink-0 text-warn">{count} {count === 1 ? "needs" : "need"} you</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
        {!nativeOpen && <button onClick={() => void chooseFolder("existing", true)} disabled={!!opening}
          className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-fg-2 hover:bg-line hover:text-fg">
          <FolderOpen size={14} className="shrink-0 text-fg-3" /> Open Folder…
        </button>}

        <div className="side-foot">
          {updateControl}
          {window.shiproom?.sendFeedback && <button className="side-item" onClick={() => setFeedback(true)}><ClipboardPen size={15} aria-hidden="true" /> Report something</button>}
          <button className={`side-item ${view === "settings" ? "active" : ""}`} onClick={() => dispatch({ type: "view", view: "settings" })}>
            <SettingsIcon size={15} /> Settings
          </button>
          {/* Calls are part of the preview's script. Nothing calls the owner yet, so with real agents it is not said. */}
          {state.scripted && (
            <button className="prov-row link" style={{ paddingTop: 0 }} onClick={() => dispatch({ type: "view", view: "settings", section: "reach" })}>
              <Phone size={12} /> Calls on · quiet 22:00–07:30
            </button>
          )}
        </div>
        {sideOpen && <PaneEdge side="left" width={sideWidth} size={PROJECTS} onWidth={setSideWidth} label="Project list width" />}
      </aside>

      <main key={mission.meta.id} className="main">
        {view === "settings" ? (
          <>
            <div className="topbar"><NavButtons /><h1>Settings</h1><div className="spacer" /></div>
            <div className="content"><Settings /></div>
          </>
        ) : (
          <>
            <div className="topbar project-topbar">
              <NavButtons />
              <div className="project-heading">
                <h1 className="sr-only">{mission.meta.name}</h1>
                <HeaderFacts />
              </div>
              {state.scripted && <span className="preview-banner"><CircleDot size={11} /> UI preview · mock data</span>}
              {mission.phase === "active" && (
                <div className="flex shrink-0 items-center gap-3">
                  <span role="status" aria-label="Team status" className="inline-flex items-center gap-1.5 text-2xs text-fg-2">
                    <span aria-hidden="true" className={`live-dot ${mission.paused ? "off" : ""}`} />
                    {mission.paused ? "Paused" : "Live"}
                  </span>
                  <button className="btn" onClick={() => { dispatch({ type: "pause-team" }); toast(mission.paused ? "Team resumed." : "Team will pause at the next safe point.", mission.paused ? "resume" : "pause"); }}>
                    {mission.paused ? <><Play size={13} /> Resume team</> : <><Pause size={13} /> Pause team</>}
                  </button>
                </div>
              )}
              {overview && (
                <button className="btn" aria-controls="team-pulse" aria-expanded={railOpen}
                  aria-label={railOpen ? "Close team overview" : "Open team overview"}
                  title={railOpen ? "Close team overview" : "Open team overview"}
                  onClick={() => setRailOpen(open => !open)}>
                  <PanelRight size={16} />
                </button>
              )}
            </div>
            <div className="flex min-h-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col">
                <nav className="tabs" role="tablist">
                  {shown.map((t, i) => (
                    <button key={t.id} role="tab" aria-selected={at === t.id} className={`tab ${at === t.id ? "active" : ""}`} onClick={() => dispatch({ type: "view", view: t.id })} title={`⌘${i + 1}`}>
                      {t.label}
                      {t.id === "briefing" && needsYou > 0 && <span className="count">{needsYou}</span>}
                      {mission.unseen.includes(t.id) && at !== t.id && <span className="updated-dot" role="img" aria-label="Unread updates" title="Unread updates" />}
                      {t.id === "agents" && <span className="count n" title={`Project Lead + ${mission.team.length - 1} agents`}>{mission.team.length}</span>}
                      {t.id === "changes" && mission.changeSets.length > 0 && <span className="count n">{mission.changeSets.length}</span>}
                      {t.id === "decisions" && mission.history.length > 0 && <span className="count n">{mission.history.length}</span>}
                      {t.id === "catches" && !!mission.catches?.length && <span className="count n">{mission.catches.length}</span>}
                    </button>
                  ))}
                </nav>
                {state.sessionsEnabled && <SessionControls />}
                <div className={at === "briefing" ? "content briefing-viewport" : "content"}>
                  {at === "briefing" && <Briefing />}
                  {at === "agents" && <Agents />}
                  {at === "changes" && <Changes />}
                  {at === "plan" && <Plan key={mission.meta.id} />}
                  {at === "decisions" && <Decisions />}
                  {at === "catches" && <Catches />}
                </div>
              </div>
              {overview && railOpen && (
                <div className="relative shrink-0" style={{ width: railWidth }}>
                  <PaneEdge side="right" width={railWidth} size={TEAM_OVERVIEW} onWidth={setRailWidth} label="Team rail width" />
                  {overview}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {sheet?.kind === "add-agent" && <AddAgentSheet />}
      {sheet?.kind === "agent" && <AgentEditorSheet key={sheet.roleId ?? sheet.template?.id} roleId={sheet.roleId} template={sheet.template} />}
      {sheet?.kind === "template" && <TemplateEditorSheet template={sheet.template} isNew={sheet.isNew} />}
      {sheet?.kind === "call" && <CallOverlay />}
    </div>
    {setup === "new-project" && <Onboarding firstRun={false} {...folderSetup} />}
    {overlays}
    </>
  );
}

// Back and forward, like a browser or Finder (⌘[ and ⌘], mouse buttons, two-finger swipe).
function NavButtons() {
  const { nav } = useStore();
  return (
    <span className="-ml-1 mr-1 inline-flex items-center">
      <button className="grid h-7 w-7 place-items-center rounded-md text-fg-2 hover:bg-surface-2 hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent" disabled={!nav.back} onClick={() => nav.go(-1)} aria-label="Back" title="Back (⌘[)"><ChevronLeft size={16} /></button>
      <button className="grid h-7 w-7 place-items-center rounded-md text-fg-2 hover:bg-surface-2 hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent" disabled={!nav.forward} onClick={() => nav.go(1)} aria-label="Forward" title="Forward (⌘])"><ChevronRight size={16} /></button>
    </span>
  );
}

// A project's state in words, with an icon that means it (no colour-only dots). It says what matters most
// right now, in this order: it is waiting for the owner (a first request, an approval), it is paused, it is
// finished, or else how the work stands against the deadline.
//   label, cls, icon: the sidebar's line, which has the "N need you" count beside it.
//   heading: the compact status text below the project name.
function projectStatus(m: MissionState, { scripted, runsTeam }: { scripted: boolean; runsTeam: boolean }) {
  const i = (n: ReactNode) => <span className="inline-grid shrink-0 place-items-center">{n}</span>;
  const one = (label: string, cls: string, icon: ReactNode) => ({ label, cls, icon: i(icon), heading: label });
  // With real agents a project with no plan is a conversation: nothing is waiting, unless an answer is on its way.
  // An agent that stopped to ask is waiting on the owner, whatever else is true of the project.
  if (asking(m)) return one(asking(m) === 1 ? "Waiting for your approval" : `${asking(m)} approvals waiting`, "text-waiting", <Hand size={11} />);
  const talk = talking(m, scripted);
  if (talk) return talk === "answering" ? one(talkingWord(talk, runsTeam), "text-accent", <MessageCircle size={11} />) : one(talkingWord(talk, runsTeam), "text-fg-3", <MessageCircle size={11} />);
  if (m.phase === "ready") return one("Waiting for your request", "text-waiting", <MessageCircle size={11} />);
  if (m.phase === "drafting") return one("Sizing your request", "text-accent", <PencilRuler size={11} />);
  if (m.phase === "plan-review") return one("Waiting for your approval", "text-waiting", <ClipboardCheck size={11} />);
  if (m.paused) return one("Paused", "text-fg-3", <Pause size={11} />);
  if (m.meta.health === "done") return { ...one("Shipped", "text-fg-3", <Check size={11} />), label: m.meta.projected };
  const n = openCount(m);
  const needs = n ? ` · ${n} ${n === 1 ? "item" : "items"} to review` : "";
  const word = healthChip[m.meta.health].label;
  const due = m.meta.deadline ? `${word} · due ${m.meta.deadline}` : word;
  switch (m.meta.health) {
    case "at-risk": return { ...one(due, "text-warn", <TriangleAlert size={11} />), heading: word + needs };
    case "off-track": return { ...one(due, "text-risk", <OctagonAlert size={11} />), heading: word + needs };
    default: return {
      label: due, cls: "text-fg-2", icon: i(<CalendarCheck size={11} className="text-ok" />),
      heading: word + needs,
    };
  }
}

// The header's facts as three separate, labelled pieces: status (in its state colour), the schedule
// (due, days left, expected finish) and the folder. Each opens where you can act on it.
function HeaderFacts() {
  const { state, mission: m, dispatch, toast } = useStore();
  const st = projectStatus(m, state);
  const detailButton = "inline-flex h-6 items-center gap-1.5 rounded-[1px] bg-surface-2 px-2 text-xs text-fg-2 hover:bg-surface-3";
  const open = useOpen();
  const briefing = () => dispatch({ type: "view", view: "briefing" });
  const go =
    asking(m) ? { title: "Go to what the Project Lead is asking", run: () => open("need-first") }
    : m.phase === "ready" ? { title: "Write your request", run: () => { briefing(); setTimeout(() => document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus(), 60); } }
    : m.phase === "plan-review" ? { title: `Open the ${m.proposal ?? "plan"} to approve it`, run: () => dispatch({ type: "view", view: "plan" }) }
    : m.phase === "active" && !m.paused && openCount(m) > 0 ? { title: "Go to the first thing that needs you", run: () => { briefing(); open("need-first"); } }
    : { title: "Open the Briefing", run: briefing };
  return (
    <span className="project-facts flex min-w-0 items-center gap-2">
      <button className={`${detailButton} shrink-0 underline-offset-2 hover:underline focus-visible:underline`} onClick={go.run} title={go.title}>
        {st.heading}
      </button>
      {m.meta.health !== "done" && m.meta.deadline && (
        <button className={detailButton} onClick={() => dispatch({ type: "view", view: "plan" })} title="Open the plan">
          <CalendarClock size={12} className="text-fg-3" />
          <span>Due <span className="text-fg">{m.meta.deadline}</span></span>
          {state.scripted && m.phase === "active" && <>
            <span className="schedule-detail text-fg-3">·</span><span className="schedule-detail"><span className="text-fg">{m.meta.daysLeft}</span> days left</span>
            <span className="schedule-detail text-fg-3">·</span><span className="schedule-detail">expected <span className={m.meta.health === "at-risk" || m.meta.health === "off-track" ? "text-warn" : "text-fg"}>{m.meta.projected}</span></span>
          </>}
        </button>
      )}
      <button className={`${detailButton} min-w-0 font-mono`} title={`Open ${m.meta.repo} in Finder`}
        onClick={() => {
          const open = state.scripted ? null : openerFor(m.meta.repo);
          if (!open) return toast(`In the real app this opens ${m.meta.repo} in Finder.`);
          void open(m.meta.repo).then((r) => { if (r !== "opened") toast(`${m.meta.repo} isn't on this computer any more.`, "error"); });
        }}>
        <FolderGit2 size={12} className="shrink-0 text-fg-3" /><span className="truncate">{m.meta.repo}</span>
      </button>
    </span>
  );
}
