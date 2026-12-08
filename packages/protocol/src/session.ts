import type { ProviderQuestion } from "./questions";
// One agent's session with its vendor's tool, in the one shape every vendor's adapter speaks: what is
// needed to start it, and what it reports while it runs. Nothing here names a vendor.
import type { Permission } from "@shiproom/domain";

export type TeamSpeed = "provider" | "standard" | "fast";
export type CodeMode = "default" | "on" | "off";
export type ProviderModes = Partial<Record<"claude" | "codex", CodeMode>>;

export interface SessionSpec {
  speed?: "standard" | "fast";
  codeMode?: "on" | "off";
  /** The folder the agent works in. */
  folder: string;
  /** The member's title, as the owner knows it. */
  title: string;
  /** The role's standing instructions, as text. */
  instructions: string;
  /** A model the provider lists. */
  model: string;
  /** A reasoning level that model lists. Left out, the model's own default. */
  effort?: string;
  /** What this member may do. It is set where the session starts and cannot be widened from inside it. */
  permission: Permission;
  /** The vendor's own id of an earlier session to carry on from, so the agent remembers the conversation. */
  resume?: string;
  /** Shiproom's tools for this session (record 0008): where they are served, and their names. */
  tools?: { url: string; names: string[] };
  /**
   * The owner's project, when the session works somewhere else in it (an engineer's worktree): what the owner
   * trusted or allowed for the project holds for it. Left out, the folder is the project.
   */
  project?: string;
}

/** Tokens, as the vendor's tool counted them. */
export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number }
export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
export const tokensOf = (u: Usage) => u.input + u.output + u.cacheRead + u.cacheWrite;

/** Who is charged for the session: the owner's subscription, or a key set in their environment. */
export type PaidBy = "subscription" | "api-key" | "unknown";

// What a session reports. Every adapter sends all of these that apply; nothing else is assumed of a vendor.
export type AgentEvent =
  /** The tool is running. `session` is its own id for the conversation, which a later session can resume. */
  | { type: "started"; session: string; model: string; paidBy: PaidBy; version?: string }
  /** One message from the agent as it is being written: the whole text so far. */
  | { type: "writing"; message: string; text: string }
  /** That message, finished. */
  | { type: "said"; message: string; text: string }
  | { type: "tool-started"; call: string; tool: string; what: string }
  | { type: "tool-finished"; call: string; ok: boolean }
  /**
   * The agent wants to do something its permission does not cover, and waits for an answer. `why` is its own
   * reason, where it gives one; `canRemember` says the answer can stand for the rest of the session.
   */
  | { type: "permission-asked"; request: string; tool: string; what: string; why?: string; canRemember?: boolean; questions?: ProviderQuestion[] }
  | { type: "request-expired"; request: string }
  | { type: "permission-answered"; request: string; allowed: boolean }
  /** It tried something its access does not cover and was refused without asking. */
  | { type: "refused"; tool: string; why: string }
  /** How much of the plan's usage window is used (0 to 1) and when it starts again, where the vendor says. */
  | { type: "usage-window"; used: number | null; resetsAt: number | null; limited: boolean }
  /** The agent has answered and waits for the next message. `costUsd` is the tool's own estimate, where it gives one. */
  | { type: "turn-finished"; usage: Usage; costUsd: number | null; interrupted: boolean }
  | { type: "turn-failed"; why: string }
  /** The tool has stopped. Not `clean` means it stopped by itself, with `why` when it said. */
  | { type: "closed"; clean: boolean; why?: string };
