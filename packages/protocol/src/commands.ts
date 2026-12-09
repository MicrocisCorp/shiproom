// Everything the owner can ask of the engine. A command is plain data, so it can cross a process boundary,
// and it names the project it is about: the engine does not know which project is on screen.
//
// A command returns nothing. What it did, and anything an agent says back, shows up in the next workspace.
import { isProviderId } from "@shiproom/domain";
import type { AgentTemplate, Permission } from "@shiproom/domain";
import { isAnswers, type ProviderAnswers } from "./questions";
import type { Role } from "./agents";
import type { FeedItem, Milestone, Rule, View } from "./project";

export type Attachment = NonNullable<FeedItem["attachments"]>[number];

export type Command =
  // Where the owner is looking. The engine uses it to mark things as seen and to know the owner is present.
  | { type: "look"; project: string; view: View }
  | { type: "look-away" }
  // Talking with the Project Lead, which decides what a message is: a request, a change, a question.
  | { type: "say"; project: string; text: string; attachments?: Attachment[] }
  | { type: "discuss"; project: string; id: string; text: string }
  | { type: "decide"; project: string; id: string; option: string; assumptions?: Record<string, number> }
  | { type: "impact-resolve"; project: string; id: string; outcome: "confirmed" | "alternative" | "cancelled"; alt?: string }
  // The plan, while it is still a proposal.
  | { type: "set-deadline"; project: string; deadline: string; daysLeft: number }
  | { type: "set-milestones"; project: string; milestones: Milestone[] }
  | { type: "verify-requirement"; project: string; requirement: string }
  | { type: "resolve-spec-suggestion"; project: string; id: string; savedPath?: string }
  | { type: "plan-from-spec"; suggestionId?: string; project: string; path: string; revision: string }
  | { type: "approve-plan"; project: string }
  // The team. A task held up (its engineer's tool stopped, a reviewer did not report) is tried again.
  | { type: "retry-task"; project: string; task: string }
  | { type: "pause-team"; project: string; paused?: boolean }
  | { type: "agent-pause"; project: string; roleId: string }
  | { type: "add-role"; project: string; template: AgentTemplate & { reasoning?: string } }
  | { type: "upsert-role"; project: string; role: Role }
  | { type: "remove-role"; project: string; roleId: string }
  // How freely the members that may change code act on the project, and the owner's answer when one asks.
  | { type: "set-review-mode"; project: string; mode: "handoff" | "continuous" }
  | { type: "set-permission"; project: string; level: Permission }
  | { type: "answer-permission"; project: string; request: string; allow: boolean; remember?: boolean; answers?: ProviderAnswers }
  // A reviewer's note on a change.
  | { type: "note-act"; project: string; csId: string; path: string; line: number; role: string; act: "apply" | "dismiss" | "defer"; reason?: string }
  // Projects.
  // `repo` is the folder as the owner reads it (~/Code/notes); `folder` is where it is on this machine.
  | { type: "create-mission"; id: string; name: string; repo: string; folder: string; fresh: boolean; team: AgentTemplate[] }
  | { type: "enable-session-coding"; project: string }
  | { type: "create-session"; project: string; id: string }
  | { type: "rename-session"; project: string; title: string }
  | { type: "archive-session"; project: string; archived: boolean }
  | { type: "review-session"; project: string }
  | { type: "integrate-session"; project: string; head: string }
  | { type: "remove-mission"; id: string }
  // Settings that belong to no project.
  | { type: "team-speed"; speed: import("./session").TeamSpeed }
  | { type: "provider-mode"; provider: "claude" | "codex"; mode: import("./session").CodeMode }
  | { type: "autonomy"; what: string; rule: Rule }
  | { type: "upsert-template"; template: AgentTemplate }
  | { type: "remove-template"; id: string }
  | { type: "add-provider"; name: string; cli: string }
  | { type: "provider-fix"; id: string };

// ---------- checking a command that arrives from somewhere else ----------
// A command from another process is not trusted. It is passed on only if it is one of the commands above
// with every field of the right kind, so the engine never sees half a command. Whether the thing it names
// still exists (a decision, a change) is the engine's to check: that can change while a command is on its way.
type Check = (x: unknown) => boolean;
const text: Check = (x) => typeof x === "string";
const name: Check = (x) => typeof x === "string" && x !== "";
const number: Check = (x) => typeof x === "number" && Number.isFinite(x);
const flag: Check = (x) => typeof x === "boolean";
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const oneOf = (...values: string[]): Check => (x) => typeof x === "string" && values.includes(x);
const maybe = (check: Check): Check => (x) => x === undefined || check(x);
const listOf = (each: Check): Check => (x) => Array.isArray(x) && x.every(each);
export const isDecisionAssumptions = (x: unknown): x is Record<string, number> => record(x) && Object.keys(x).length <= 32 && Object.values(x).every(number);
const shaped = (fields: Record<string, Check>): Check => (x) => record(x) && Object.entries(fields).every(([k, check]) => check(x[k]));

const view = oneOf("briefing", "agents", "changes", "plan", "decisions", "catches", "team", "settings");
const kind = oneOf("orchestrator", "lead", "implementor", "reviewer");
const vendor = isProviderId;
const access = oneOf("read", "worktree", "talk");
const agent = { id: name, name: text, title: text, kind, focus: text, provider: vendor, model: text, authority: access, trigger: text, rules: listOf(text), checks: listOf(text) };
const template = shaped({ ...agent, group: oneOf("Leadership", "Build", "Review", "Quality", "Operations"), summary: text, reasoning: maybe(text) });
const role = shaped({
  ...agent, reasoning: maybe(text), status: oneOf("working", "reviewing", "waiting", "idle", "stopped", "blocked"), task: text, branch: maybe(text),
  elapsed: text, turns: number, terminal: listOf(shaped({ t: text, s: text })), templateId: maybe(text),
});
const task = shaped({
  requirements: maybe(x => Array.isArray(x) && x.length <= 10 && x.every(v => typeof v === "string" && v.trim().length > 0 && v.length <= 400)),
  id: name, title: text, detail: maybe(text), owner: text, state: oneOf("done", "active", "review", "todo", "blocked", "dropped"), note: maybe(text),
  waitsOn: maybe(shaped({ decision: maybe(text), task: maybe(text) })),
});
const milestone = shaped({ id: name, title: text, due: text, state: oneOf("done", "active", "todo"), tasks: listOf(task) });
// A size is a count of bytes: the log reads back only what this lets in (log/facts.ts).
const attachment = shaped({ id: name, name: text, type: text, size: (x) => number(x) && (x as number) >= 0, url: maybe(text), content: maybe(text), projectPath: maybe(text) });

// Every command, with a check for each of its fields. The compiler keeps this and the type above in step:
// a command or a field added there does not compile until it has a check here.
const FIELDS: { [T in Command["type"]]: Record<Exclude<keyof Extract<Command, { type: T }>, "type">, Check> } = {
  "look": { project: name, view },
  "look-away": {},
  "say": { project: name, text, attachments: maybe(listOf(attachment)) },
  "discuss": { project: name, id: name, text },
  "decide": { project: name, id: name, option: name, assumptions: maybe(isDecisionAssumptions) },
  "impact-resolve": { project: name, id: name, outcome: oneOf("confirmed", "alternative", "cancelled"), alt: maybe(text) },
  "set-deadline": { project: name, deadline: text, daysLeft: number },
  "set-milestones": { project: name, milestones: listOf(milestone) },
  "verify-requirement": { project: name, requirement: name },
  "resolve-spec-suggestion": { project: name, id: name, savedPath: maybe(name) },
  "plan-from-spec": { suggestionId: maybe(name), project: name, path: name, revision: name },
  "approve-plan": { project: name },
  "retry-task": { project: name, task: name },
  "pause-team": { project: name, paused: maybe(flag) },
  "agent-pause": { project: name, roleId: name },
  "add-role": { project: name, template },
  "upsert-role": { project: name, role },
  "remove-role": { project: name, roleId: name },
  "set-review-mode": { project: name, mode: oneOf("handoff", "continuous") },
  "set-permission": { project: name, level: oneOf("read", "ask", "auto", "full") },
  "answer-permission": { project: name, request: text, allow: flag, remember: maybe(flag), answers: maybe(isAnswers) },
  "note-act": { project: name, csId: name, path: text, line: number, role: text, act: oneOf("apply", "dismiss", "defer"), reason: maybe(text) },
  "create-mission": { id: name, name: text, repo: text, folder: text, fresh: flag, team: listOf(template) },
  "enable-session-coding": { project: name },
  "create-session": { project: name, id: name },
  "rename-session": { project: name, title: name },
  "archive-session": { project: name, archived: flag },
  "review-session": { project: name },
  "integrate-session": { project: name, head: name },
  "remove-mission": { id: name },
  "team-speed": { speed: oneOf("provider", "standard", "fast") },
  "provider-mode": { provider: oneOf("claude", "codex"), mode: oneOf("default", "on", "off") },
  "autonomy": { what: name, rule: oneOf("free", "review", "ask") },
  "upsert-template": { template },
  "remove-template": { id: name },
  "add-provider": { name: text, cli: text },
  "provider-fix": { id: name },
};

export function isCommand(x: unknown): x is Command {
  if (!record(x) || typeof x.type !== "string" || !Object.hasOwn(FIELDS, x.type)) return false;
  const fields: Record<string, Check> = FIELDS[x.type as Command["type"]];
  return Object.entries(fields).every(([k, check]) => check(x[k]));
}
// The commands that are about one project.
export const needsProject = (type: Command["type"]) => "project" in FIELDS[type];
