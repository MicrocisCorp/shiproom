// What the owner made is still there after a relaunch: the projects they created, which one was open, and
// the settings they changed (what needs them, the agent library). It is kept in the app's own storage on
// this Mac. Nothing is written to a project folder (the preview never writes there), and the demo projects
// are never saved: demo mode neither reads nor writes this.
// In the real app each project's state lives in its own .shiproom/ folder and this holds only the list.
import type { AgentTemplate } from "@shiproom/domain";
import type { MissionState, Rule } from "@shiproom/protocol";

const KEY = "shiproom.workspace";
const UNREADABLE = "shiproom.workspace.unreadable";
// The app was called Atrium until December 2026. What it saved under that name is read once, carried over
// and then cleared, so the owner's projects are still there after the rename.
const OLD_KEY = "atrium.workspace";
const VERSION = 3;
// Version 1 was written when the owner's contact was still called the Project Coordinator. The app names it in
// what it writes (who an entry is from, who raised a decision), so a version 1 save is renamed once on the way in.
const upgrade = (raw: string) => raw.replaceAll("Project Coordinator", "Project Lead");
// Versions 1 and 2 were written as Atrium, which put its own name in the branches and worktree paths it made up
// for a project. Only those are renamed: a folder or project of the owner's that is called atrium stays as it is.
const renamed = (s: string) => s
  .replace(/(?<![\w/.-])atrium\/(?=\w)/g, "shiproom/")
  .replace(/(?<![\w/-])\.atrium\//g, ".shiproom/")
  .replaceAll("~/.atrium/", "~/.shiproom/");
function rename(x: unknown): unknown {
  if (typeof x === "string") return renamed(x);
  if (Array.isArray(x)) return x.map(rename);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k === "atrium" ? "shiproom" : k, rename(v)]));
  return x;
}

export interface Saved {
  missions: MissionState[];
  currentId: string;
  autonomy: Record<string, Rule>;
  templates: AgentTemplate[];
  clock: number; // minutes into the preview's day when this was saved, so restored work continues from there
}

const PHASES = ["ready", "drafting", "plan-review", "active", "done"];
const LISTS = ["team", "decisions", "events", "milestones", "changeSets", "history", "impacts", "changes", "planLog", "unseen"] as const;
const MAPS = ["answers", "discussions", "reviews"] as const;
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

// Storage is outside the app's control (another version wrote it, or it was edited by hand), so a project is
// restored only if it has the shape every screen reads.
function isMission(x: unknown): x is MissionState {
  if (!obj(x) || !obj(x.meta)) return false;
  const { id, name, repo } = x.meta;
  return typeof id === "string" && !!id && typeof name === "string" && typeof repo === "string"
    && PHASES.includes(x.phase as string)
    && LISTS.every((k) => Array.isArray(x[k])) && MAPS.every((k) => obj(x[k]));
}
const isTemplate = (x: unknown): x is AgentTemplate =>
  obj(x) && typeof x.id === "string" && typeof x.title === "string" && typeof x.kind === "string" && Array.isArray(x.rules) && Array.isArray(x.checks);

export interface Loaded { workspace: Saved | null; problem: string | null }

// Where it is kept: the browser's localStorage in the app, anything with the same three calls in a test.
export interface KeyValue { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

export function load(localStorage: KeyValue): Loaded {
  let raw: string | null;
  try { raw = localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY); } catch { return { workspace: null, problem: null }; } // no storage: nothing was saved
  if (!raw) return { workspace: null, problem: null };
  try {
    let data: unknown = JSON.parse(raw);
    if (obj(data) && data.version === 1) data = { ...(JSON.parse(upgrade(raw)) as Record<string, unknown>), version: 2 };
    if (obj(data) && data.version === 2) data = { ...(rename(data) as Record<string, unknown>), version: VERSION };
    if (!obj(data) || data.version !== VERSION || !Array.isArray(data.missions)) throw new Error("unknown format");
    const missions = data.missions.filter(isMission);
    const lost = data.missions.length - missions.length;
    // The next save would drop what couldn't be read for good, so the original is kept beside it.
    if (lost) try { localStorage.setItem(UNREADABLE, raw); } catch { /* storage full: the readable projects still load */ }
    return {
      workspace: {
        missions,
        currentId: typeof data.currentId === "string" ? data.currentId : "",
        autonomy: obj(data.autonomy) ? Object.fromEntries(Object.entries(data.autonomy).filter(([, v]) => v === "free" || v === "review" || v === "ask")) as Record<string, Rule> : {},
        templates: Array.isArray(data.templates) ? data.templates.filter(isTemplate) : [],
        clock: typeof data.clock === "number" && Number.isFinite(data.clock) ? data.clock : 0,
      },
      problem: lost ? `${lost} saved project${lost > 1 ? "s" : ""} couldn't be read and ${lost > 1 ? "were" : "was"} left out. The saved data was kept.` : null,
    };
  } catch {
    // Keep what was there instead of overwriting it with an empty list, so it can still be recovered.
    try { localStorage.setItem(UNREADABLE, raw); localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch { /* nothing more can be done here */ }
    return { workspace: null, problem: "Your saved projects couldn't be read, so Shiproom started empty. The saved data was kept." };
  }
}

// A file the owner attached is shown from memory; that link dies with the window, so only its name, type
// and size are kept.
function portable(m: MissionState): MissionState {
  if (!m.events.some((e) => e.attachments?.some((a) => a.url?.startsWith("blob:")))) return m;
  return { ...m, events: m.events.map((e) => (e.attachments ? { ...e, attachments: e.attachments.map((a) => (a.url?.startsWith("blob:") ? { ...a, url: undefined } : a)) } : e)) };
}

// False when it could not be written (storage full or switched off); the caller tells the owner.
export function save(localStorage: KeyValue, w: Saved): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...w, missions: w.missions.map(portable) }));
    localStorage.removeItem(OLD_KEY); // carried over now, and a project removed later must not survive in the old copy
    return true;
  } catch { return false; }
}
