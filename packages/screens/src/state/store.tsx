// What is on screen: which project and tab, what is open over them, and where the owner has been. Everything
// about the projects themselves comes from an engine through the engine port: the screens send it commands
// and are shown its workspace, and never know which engine it is.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AgentTemplate } from "@shiproom/domain";
import type { Engine } from "@shiproom/engine-port";
import { needsProject, type Command, type MissionState, type View, type Workspace } from "@shiproom/protocol";
import { onboarded } from "../host/folder";
import { canGo, history as navHistory, onPop, push as navPush, replace as navReplace, restoreScroll, type NavState } from "../shell/nav";

export type Sheet =
  | { kind: "add-agent" }
  | { kind: "agent"; roleId?: string; template?: AgentTemplate }
  | { kind: "template"; template: AgentTemplate; isNew: boolean }
  | { kind: "call" }
  | { kind: "add-cli"; provider?: string };

export type ToastKind = "info" | "success" | "warning" | "error" | "speed" | "model" | "reasoning" | "permission" | "pause" | "resume" | "dictation" | "team" | "remove" | "retry" | "provider";
interface UiState {
  currentId: string;
  view: View;
  settingsSection: string;
  sheet: Sheet | null;
  // The setup journey: the first run stands in for the app; a new project opens the same steps over it.
  setup: "first-run" | "new-project" | null;
  toast: { text: string; kind: ToastKind } | null;
  compose: { text: string; at: number } | null;
  focus: { kind: "decision" | "task" | "milestone" | "briefing-entry" | "file" | "branch" | "agent"; value: string; at: number } | null;
  // A project the owner has just asked for. It opens when the engine has it, which with an engine in another
  // process is a moment later; until then what was on screen stays.
  opening: string | null;
}
// What a screen reads: what is on screen, and the engine's workspace.
export type AppState = UiState & Omit<Workspace, "open" | "notice">;

type UiAction =
  | { type: "select-mission"; id: string }
  | { type: "restore"; nav: NavState }
  | { type: "view"; view: View; section?: string }
  | { type: "toast"; text: string | null; kind?: ToastKind }
  | { type: "compose"; text: string }
  | { type: "focus"; kind: "decision" | "task" | "milestone" | "briefing-entry" | "file" | "branch" | "agent"; value: string; view: View }
  | { type: "sheet"; sheet: Sheet | null }
  | { type: "setup"; mode: UiState["setup"] };
// A command as a screen sends it: it is about the project on screen unless it names another. Where the owner
// is looking is not a screen's to say: the store reports it.
type OnScreen<C> = C extends { project: string } ? Omit<C, "project"> & { project?: string } : C;
export type Action = UiAction | OnScreen<Exclude<Command, { type: "look" | "look-away" }>>;

const UI: ReadonlySet<string> = new Set<UiAction["type"]>(["select-mission", "restore", "view", "toast", "compose", "focus", "sheet", "setup"]);
const isCommand = (a: Action): a is OnScreen<Exclude<Command, { type: "look" | "look-away" }>> => !UI.has(a.type);

function initial(ws: Workspace): UiState {
  const q = new URLSearchParams(location.search);
  const deepLink = ["view", "section", "add"].some((k) => q.has(k));
  return {
    currentId: ws.open,
    view: (q.get("view") as View) ?? "briefing",
    settingsSection: q.get("section") ?? "providers",
    sheet: q.has("add") ? { kind: "add-agent" } : null,
    // An explicit demo opens its sample workspace even on a fresh install.
    setup: !ws.missions.length ? "first-run" : q.has("new") ? "new-project" : q.has("first-run") || (ws.scripted && !ws.demo && !deepLink && !onboarded.get()) ? "first-run" : null,
    toast: null, focus: null, compose: null, opening: null,
  };
}

function reduce(s: UiState, a: Action, ws: Workspace): UiState {
  switch (a.type) {
    case "select-mission": return { ...s, opening: null, sheet: null, compose: null, focus: null, currentId: a.id, view: s.view === "settings" ? "briefing" : s.view };
    case "view": return { ...s, view: a.view, focus: null, settingsSection: a.section ?? s.settingsSection };
    case "toast": return { ...s, toast: a.text ? { text: a.text, kind: a.kind ?? "info" } : null };
    case "compose": return { ...s, view: "briefing", compose: { text: a.text, at: Date.now() } };
    case "focus": return { ...s, view: a.view, focus: { kind: a.kind, value: a.value, at: Date.now() } };
    case "sheet": return { ...s, sheet: a.sheet };
    // Setup can only be left when there is a project to go to.
    case "setup": return !a.mode && !ws.missions.length ? s : { ...s, setup: a.mode, sheet: null };
    // A history entry from before the first project was created names no project: stay on the current one.
    case "restore": return { ...s, opening: null, compose: null, currentId: ws.missions.some((m) => m.meta.id === a.nav.mission) ? a.nav.mission : s.currentId, view: a.nav.view, settingsSection: a.nav.section ?? s.settingsSection, focus: a.nav.focus ? { ...a.nav.focus, at: Date.now() } : null, sheet: null };
    case "create-session":
    case "create-mission": return { ...s, opening: a.id };
    default: return s;
  }
}

// What is on screen has to fit what the engine has: a project that is gone cannot stay open, and with no
// project left there is nothing to show but the first run.
function settle(s: UiState, ws: Workspace): UiState {
  if (!ws.missions.length) return s.setup === "first-run" && !s.currentId && (!s.sheet || s.sheet.kind === "add-cli") ? s : { ...s, currentId: "", view: "briefing", setup: "first-run", sheet: null };
  // A new project opens on its Briefing, and setup is over.
  if (s.opening && ws.missions.some((m) => m.meta.id === s.opening)) return { ...s, currentId: s.opening, compose: null, focus: null, view: "briefing", sheet: null, setup: null, opening: null };
  if (ws.missions.some((m) => m.meta.id === s.currentId)) return s;
  return { ...s, currentId: ws.missions.find((m) => m.meta.id === ws.open)?.meta.id ?? ws.missions[0].meta.id };
}

interface Ctx {
  state: AppState;
  mission: MissionState;
  dispatch: (a: Action) => void;
  toast: (text: string, kind?: ToastKind) => void;
  nav: { back: boolean; forward: boolean; go: (d: -1 | 1) => void };
}
const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ engine, children }: { engine: Engine; children: ReactNode }) {
  const ws = useSyncExternalStore(engine.subscribe, engine.snapshot);
  const [raw, setUi] = useState(() => initial(engine.snapshot()));
  const ui = useMemo(() => settle(raw, ws), [raw, ws]);
  const currentId = ui.currentId;
  // Once a new project has opened, that is where the owner is: whatever they do next starts from there.
  const asked = useRef(false);
  useEffect(() => {
    if (!raw.opening || ui.opening) return;
    asked.current = false;
    setUi((s) => settle(s, engine.snapshot()));
  }, [raw.opening, ui.opening, engine]);

  const dispatch = useCallback((a: Action) => {
    // One project is asked for at a time: a second click while the first is on its way makes no second project.
    if (a.type === "create-mission") { if (asked.current) return; asked.current = true; }
    if (isCommand(a)) engine.send((needsProject(a.type) && !("project" in a && a.project) ? { ...a, project: currentId } : a) as Command);
    setUi((s) => reduce(s, a, engine.snapshot()));
  }, [engine, currentId]);
  useEffect(() => window.shiproom?.onNotification?.(target => {
    if (!engine.snapshot().missions.some(m => m.meta.id === target.project)) return;
    dispatch({ type: "setup", mode: null });
    dispatch({ type: "select-mission", id: target.project });
    if (target.decision) dispatch({ type: "focus", kind: "decision", view: "decisions", value: target.decision });
    else dispatch({ type: "view", view: target.view });
  }), [engine, dispatch]);
  const toast = useCallback((text: string, kind?: ToastKind) => dispatch({ type: "toast", text, kind }), [dispatch]);

  // The engine is told where the owner is looking, before the screen is painted: what is on screen is no
  // longer new. During the first run the app is not on screen at all.
  const away = !!ui.setup || !!ui.sheet || !ui.currentId;
  const activeUnread = ws.missions.find(m => m.meta.id === ui.currentId)?.unseen.includes(ui.view);
  useLayoutEffect(() => {
    const look = () => engine.send(away || document.hidden ? { type: "look-away" } : { type: "look", project: ui.currentId, view: ui.view });
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [engine, away, ui.currentId, ui.view, activeUnread]);

  // Something the engine has to tell the owner that belongs to no project.
  const told = useRef(0);
  useEffect(() => {
    if (!ws.notice || ws.notice.id === told.current) return;
    told.current = ws.notice.id;
    setUi((s) => ({ ...s, toast: { text: ws.notice!.text, kind: "info" } }));
  }, [ws.notice]);

  // Navigation history: each move to another project, tab or linked item is an entry; back restores it.
  const [navState, setNav] = useState(canGo());
  const popped = useRef(false);
  const written = useRef<string | null>(null); // the place last written to history, so the same one is never written twice
  const navKey = `${ui.currentId}|${ui.view}|${ui.view === "settings" ? ui.settingsSection : ""}|${ui.focus?.at ?? ""}`;
  useEffect(() => {
    const entry: NavState = { mission: ui.currentId, view: ui.view, section: ui.settingsSection, focus: ui.focus };
    if (written.current === navKey) return;
    const first = written.current === null;
    written.current = navKey;
    if (first) navReplace(entry);
    else if (popped.current) popped.current = false;
    else navPush(entry);
    setNav(canGo());
  }, [navKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onPop((n) => { popped.current = true; dispatch({ type: "restore", nav: n }); if (!n.focus) restoreScroll(n.scroll); setNav(canGo()); }), [dispatch]);
  const go = useCallback((d: -1 | 1) => navHistory.go(d), []);
  const nav = useMemo(() => ({ ...navState, go }), [navState, go]);

  const state = useMemo<AppState>(() => ({ ...ui, sessionsEnabled: ws.sessionsEnabled, sessionJobs: ws.sessionJobs, missions: ws.missions, autonomy: ws.autonomy, teamSpeed: ws.teamSpeed, providerModes: ws.providerModes, templates: ws.templates, providers: ws.providers, models: ws.models, demo: ws.demo, scripted: ws.scripted, runsTeam: ws.runsTeam }), [ui, ws]);
  // There is no current project until the first one is created. Only the first run is on screen then (App),
  // and it never reads this.
  const mission = ws.missions.find((m) => m.meta.id === ui.currentId)!;
  const value = useMemo(() => ({ state, mission, dispatch, toast, nav }), [state, mission, dispatch, toast, nav]);
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside StoreProvider");
  return c;
}
