// Opening a code folder. In the desktop app the system's folder dialog is shown and Shiproom reads what the
// folder holds (electron/scan.cjs: facts from the file system and git, read-only). In a plain browser there
// is no dialog, so a sample folder stands in and the flow stays clickable.

export interface FolderScan {
  path: string;
  display: string; // the path with the home folder shortened to ~
  name: string;
  empty: boolean;
  items: number;
  // Each git fact is null when git did not answer for it (not installed, timed out): unknown, never a guess.
  git: { root: string; branch: string | null; detached: boolean; commits: number | null; files: number | null } | null;
  stack: string[];
  manifests: string[];
  agentFiles: string[]; // instruction files the provider CLIs already read (CLAUDE.md, AGENTS.md, …)
  shiproom: boolean; // the folder already has .shiproom/
  ci: boolean;
}

export type OpenMode = "existing" | "new";
export type OpenResult =
  | { ok: true; folder: FolderScan }
  | { ok: false; reason: "cancelled" | "no-access" | "unreadable" | "refused"; path?: string };

export type AppearanceMode = "system" | "light" | "dark";

export interface DictationEvent { id: string; type: "recording" | "partial" | "final" | "error"; text?: string; message?: string }
export interface DesktopUpdate {installed:string; latest:string; required:boolean; reason:string; phase:"current"|"available"|"downloading"|"ready"|"restarting";percent:number;issue:string}
declare global {
  interface Window { shiproom?: {
    onOpenFolderRequested?: (listener: () => void) => () => void;
    specifications?: {
    template(project: string, kind: string): Promise<string | null>;
    list(project: string): Promise<string[]>;
    read(project: string, path: string): Promise<import("@shiproom/protocol").SpecificationFile[]>;
    save(project: string, path: string, expected: string | null, content: string): Promise<import("@shiproom/protocol").SpecificationFile>;
  }; pickSpecification?: (project: string) => Promise<string | null>; openSample?: () => Promise<void>; updates?: {action(op:"read"|"check"|"download"|"install"|"website"):Promise<DesktopUpdate|null>;listen(fn:(s:DesktopUpdate)=>void):()=>void}; sendFeedback?: (description: string, screenshots: string[]) => Promise<void>; appearance?: {
    read(): Promise<AppearanceMode>;
    set(mode: AppearanceMode): Promise<AppearanceMode>;
    listen(callback: (mode: AppearanceMode) => void): () => void;
  }; billing?: (action: "logout" | "code" | "verify" | "start" | "status" | "buy" | "restore" | "portal" | "copy", input?: string) => Promise<{active:boolean; status:string; sandbox:boolean; legacy?:boolean; trialEndsAt?: number}>; dictation?: { control(action: "start" | "stop" | "cancel", id: string): Promise<void>; listen(fn: (event: DictationEvent) => void): () => void }; onNotification?: (callback: (target: { project: string; decision?: string; view: "briefing" | "plan" | "decisions" }) => void) => () => void; addProvider?: (name: string, command: string, args: string[]) => Promise<string | null>; verifyProvider?: () => Promise<void>; installProvider?: (id: string, source?: string) => Promise<void>; providerLogin?: (id: string) => Promise<void>; storeEdition?: boolean; codexHome?: string; platform: string; preview: boolean; openFolder?: (mode: OpenMode) => Promise<OpenResult>; open?: (target: string, base?: string) => Promise<"opened" | "missing" | "ambiguous" | "refused"> } }
}

const samples: Record<OpenMode, FolderScan> = {
  existing: {
    path: "/Users/you/Code/field-notes", display: "~/Code/field-notes", name: "Field Notes", empty: false, items: 14,
    git: { root: "/Users/you/Code/field-notes", branch: "main", detached: false, commits: 212, files: 148 },
    stack: ["Next.js", "React", "Tailwind", "Vitest", "TypeScript"], manifests: ["package.json", "tsconfig.json"],
    agentFiles: ["CLAUDE.md"], shiproom: false, ci: true,
  },
  new: {
    path: "/Users/you/Code/new-project", display: "~/Code/new-project", name: "new-project", empty: true, items: 0,
    git: null, stack: [], manifests: [], agentFiles: [], shiproom: false, ci: false,
  },
};

export const hasSystemDialog = () => typeof window.shiproom?.openFolder === "function";

export async function openFolder(mode: OpenMode): Promise<OpenResult> {
  if (window.shiproom?.openFolder) {
    try { return await window.shiproom.openFolder(mode); } catch { return { ok: false, reason: "unreadable" }; }
  }
  return { ok: true, folder: samples[mode] };
}

// Whether the first run has been completed on this Mac.
const KEY = "shiproom.onboarded";
const OLD_KEY = "atrium.onboarded"; // written while the app was still called Atrium; still counts
export const onboarded = {
  get: () => { try { return localStorage.getItem(KEY) === "1" || localStorage.getItem(OLD_KEY) === "1"; } catch { return false; } },
  set: (done: boolean) => {
    try {
      if (done) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY);
      localStorage.removeItem(OLD_KEY);
    } catch { /* storage unavailable: the first run simply shows again */ }
  },
};
