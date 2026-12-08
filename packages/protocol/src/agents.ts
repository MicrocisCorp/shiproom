// The vendors' tools on this Mac, the models they offer, and the members of a team.
import type { Authority, Permission, ProviderId, RoleKind } from "@shiproom/domain";
import type { TermLine } from "./evidence";

export interface Provider {
  id: ProviderId;
  name: string;
  cli: string;
  version: string;
  account: string;
  plan: string;
  signedIn: boolean;
  usage: number | null; // share of the current plan window used, 0..1; null until the tool has said
  windowResets: string;
  // Readiness of the CLI on this Mac. Anything but "ready" blocks agents that use this provider.
  status: "ready" | "update" | "missing" | "signed-out" | "unavailable";
  problem?: string;
  latest?: string;
  fixing?: boolean;
  installSource?: string;
  /** What the owner runs in a terminal to put it right, where Shiproom cannot do it for them. */
  fix?: string;
  /** The account the tool is signed in to, as the tool names it (an email address, usually). Shown to the owner only. */
  who?: string;
  displayName?: string;
  organization?: string;
  /** The vendor's own page for installing and signing in. */
  help?: string;
  /** What the owner runs in a terminal, in order, to sign the tool in to another account. */
  switchAccount?: string[];
}

export function providerIdentity(p: Provider): string {
  if (!p.signedIn) return "";
  return [...new Set([p.displayName, p.who, p.organization].filter(Boolean))].join(" · ");
}

export interface Model {
  id: string;
  name: string;
  provider: ProviderId;
  note: string;
  reasoning: string[]; // the levels this model's CLI exposes, lowest to highest
  /** "session" means the provider lists speed choices after applying this model's settings. */
  supportsFastMode?: boolean | "session";
  defaultReasoning: string;
}

/** Seed a new role from this machine's available accounts. Explicit choices belong to the owner. */
export function availableChoice(wanted: { provider: ProviderId; model: string; reasoning: string }, providers: Provider[], models: Model[]) {
  const ready = models.filter(model => providers.some(p => p.id === model.provider && p.status === "ready"));
  if (ready.some(m => m.provider === wanted.provider && m.id === wanted.model)) return wanted;
  const next = ready.find(m => m.provider === wanted.provider) ?? ready[0];
  return next ? { provider: next.provider, model: next.id, reasoning: next.defaultReasoning } : wanted;
}

export type AgentStatus = "working" | "reviewing" | "waiting" | "idle" | "stopped" | "blocked";

export interface Role {
  reportedModel?: string;
  terminalSession?: { id: string; provider: "claude" | "codex"; folder: string; permission: Permission; codeMode?: "on" | "off" };
  id: string;
  reasoning?: string;
  name: string;
  title: string;
  kind: RoleKind;
  focus: string;
  provider: ProviderId;
  model: string;
  authority: Authority;
  trigger: string;
  status: AgentStatus;
  task: string;
  branch?: string;
  elapsed: string;
  turns: number;
  terminal: TermLine[];
  rules: string[];
  checks: string[];
  templateId?: string;
  /** What its tool reports it has used on this project. Absent until a tool has reported. */
  used?: { tokens: number; costUsd: number | null };
}

// The preview's original Astra choice is also stored in early real projects and custom role packs.
export const cliModelId = (provider: ProviderId, id: string) =>
  provider === "codex" && id === "astra-6.2" ? "gpt-6.2-astra" : id;

export const modelOf = (models: Model[], id: string) => models.find((m) => m.id === id);
/** Presentation only. Sessions and provider commands retain the original model identifier. */
export function modelName(models: Model[], id: string, provider?: ProviderId): string {
  const catalog = provider ? models.filter(m => m.provider === provider) : models;
  const exact = catalog.find(m => m.id === id || (provider && m.id === provider + "/" + id));
  const raw = exact?.name || id;
  const claude = /^(?:claude-)?(opus|sonnet|haiku|fable)-(\d+)[.-](\d+)(?:-\d{8})?(\[1m\])?$/i.exec(raw);
  if (claude) {
    const [, family, major, minor, context] = claude;
    const display = family[0].toUpperCase() + family.slice(1).toLowerCase() + " " + major + "." + minor + (context ? " [1m]" : "");
    return catalog.find(m => m.provider === "claude" && m.name.toLowerCase() === display.toLowerCase())?.name ?? display;
  }
  const gpt = /^gpt-(\d+(?:\.\d+)?)-(astra|sol|luna|terra)$/i.exec(raw);
  if (gpt) return "GPT-" + gpt[1] + "-" + gpt[2][0].toUpperCase() + gpt[2].slice(1).toLowerCase();
  const gemini = /^gemini-(\d+(?:\.\d+)?)-([a-z]+)$/i.exec(raw);
  if (gemini) return "Gemini " + gemini[1] + " " + gemini[2][0].toUpperCase() + gemini[2].slice(1).toLowerCase();
  return raw;
}
// A reasoning level must be one the model supports; otherwise fall back to the model's default.
export const reasoningFor = (models: Model[], model: string, wanted?: string) => {
  const m = modelOf(models, model);
  return m ? (wanted && m.reasoning.includes(wanted) ? wanted : m.defaultReasoning) : wanted ?? "";
};

// What stands between a vendor's tool and running, in words, with the one thing that fixes it.
export const providerIssue = (p?: Provider) =>
  !p || p.status === "ready" ? null
  : p.status === "unavailable" ? { text: p.problem ?? "Provider connection failed", cta: "Check again" }
  : p.status === "update" ? { text: `${p.name} ${p.version} needs updating to ${p.latest}`, cta: "Update" }
  : p.status === "missing" ? { text: `${p.name} isn't installed`, cta: "Install" }
  : { text: `${p.name} isn't signed in`, cta: "Sign in" };

/** Each permission level as the owner picks it, with what it lets the members that may change code do. */
export const PERMISSION_NAME: Record<Permission, string> = { read: "Read only", ask: "Ask for approval", auto: "Approve for me", full: "Full access" };
export const PERMISSION_ABOUT: Record<Permission, string> = {
  read: "Reads the project and changes nothing",
  ask: "Edits the project; asks before anything outside it or online",
  auto: "Only asks for actions its tool judges risky",
  full: "Unrestricted access to the internet and any file on your computer",
};
