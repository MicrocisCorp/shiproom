// The facts: what is written down about a project, in the order it happened. A fact is plain data that says
// what happened and when, never what the screens should show. Everything a screen is shown about a project is
// worked out from its facts (view.ts), so the log is the one place a project's state is kept.
import { isProviderId } from "@shiproom/domain";
import type { AgentTemplate, Estimate, Permission, ProviderId } from "@shiproom/domain";
import { isAnswers, isQuestions, type ProviderAnswers, type ProviderQuestion, isDecisionAssumptions, decisionFigures, impactEstimateSchema, impactProblem, type ImpactEstimate, misfit } from "@shiproom/protocol";
import type { PlanRequirement, SpecificationFile, Attachment, Decision, DecisionOption, DiffLine, PaidBy, Role, Rule, Shape, Usage } from "@shiproom/protocol";

/** A member of a team as the owner set it up. What it is doing is not kept here: that is worked out. */
export type Member = Pick<Role, "id" | "templateId" | "name" | "title" | "kind" | "focus" | "provider" | "model" | "reasoning" | "trigger" | "rules" | "checks">;
export const memberOf = (r: Member): Member => ({
  id: r.id, templateId: r.templateId, name: r.name, title: r.title, kind: r.kind, focus: r.focus, provider: r.provider, model: r.model,
  reasoning: r.reasoning, trigger: r.trigger, rules: [...r.rules], checks: [...r.checks],
});

// ---------- the team's work ----------
/** A task as it was proposed. `owner` is the id of the member who does it. Its id is its number: "1.2". */
export interface PlannedTask { requirements?: string[]; minutes?: number; id: string; title: string; detail: string; owner: string }
export interface PlannedMilestone { due?: string; id: string; title: string; tasks: PlannedTask[] }
/** A file a change touches, with its diff as far as it was kept (`cut` lines were left out). */
export interface FileChange { path: string; add: number; del: number; diff: DiffLine[]; cut?: number }
/** One item of a reviewer's checklist, as it reported it. */
export interface CheckResult { check: string; met: boolean; why?: string; where?: string; later?: Estimate }
/** One entry on the list the engineer receives. */
export interface ListEntry { text: string; where?: string; from: string[]; checks: string[]; how: "single" | "merged" | "settled"; ruling?: string; later?: Estimate }

/** `at` is when it happened, in milliseconds. `role` is the id of the member it is about. */
export type Fact =
  // `permission` is the level the project started at; a log written before there were levels leaves it out, and only read.
  | { type: "created"; at: number; id: string; name: string; repo: string; folder: string; fresh: boolean; team: Member[]; permission?: Permission; parent?: string; checkout?: import("@shiproom/protocol").SessionCheckout }
  | { type: "session-checkout"; at: number; folder: string; checkout: import("@shiproom/protocol").SessionCheckout; permission: Permission }
  | { type: "session-named"; at: number; title: string }
  | { type: "session-archived"; at: number; archived: boolean }
  | { type: "view-read"; at: number; view: import("@shiproom/protocol").View }
  | { type: "owner-said"; at: number; id: string; text: string; attachments?: Attachment[] }
  /** A member's tool started. `session` is the vendor's own id for the conversation, to carry on from later. */
  // `provider` is the tool the session belongs to; a log written before there was a second tool leaves it out, and means Claude Code.
  // `folder` is where it ran, when that was not the project's folder (an engineer's worktree): a session is carried on only where it ran.
  | { type: "session-started"; at: number; role: string; session: string; model: string; paidBy: PaidBy; version?: string; provider?: ProviderId; folder?: string; level?: Permission; codeMode?: "on" | "off" }
  /** The team engine handed a member a message: a task, a change to review, a list. Never the owner's words. */
  | { type: "told"; at: number; role: string; text: string }
  | { type: "catch-estimated"; at: number; id: string; later: Estimate }
  | { type: "progress-finding"; at: number; role: string; task: string; id: string; text: string }
  | { type: "agent-said"; at: number; role: string; id: string; text: string }
  | { type: "tool-used"; at: number; role: string; tool: string; what: string; ok: boolean }
  | { type: "refused"; at: number; role: string; tool: string; why: string }
  | { type: "turn-finished"; at: number; role: string; usage: Usage; costUsd: number | null; interrupted: boolean }
  | { type: "turn-failed"; at: number; role: string; why: string }
  | { type: "member-set"; at: number; member: Member }
  | { type: "member-removed"; at: number; role: string }
  | { type: "paused"; at: number; paused: boolean }
  /** The owner set how freely the members that may change code act. */
  | { type: "review-mode-set"; at: number; mode: "handoff" | "continuous" }
  | { type: "permission-set"; at: number; level: Permission }
  /** A member asked to do something its level does not cover, with the tool's own id for the request. */
  | { type: "permission-asked"; at: number; role: string; request: string; tool: string; what: string; why?: string; canRemember: boolean; questions?: ProviderQuestion[] }
  | { type: "request-expired"; at: number; request: string }
  /** The owner's answer; `remember` lets it stand for the rest of that session. */
  | { type: "permission-answered"; at: number; request: string; allowed: boolean; remember: boolean; answers?: ProviderAnswers }
  // The team (record 0008). `task` is a task's number.
  /** The Project Lead proposed work for the owner's request. A later proposal replaces it until one is approved. */
  | { type: "feature-check"; at: number; check: import("@shiproom/protocol").FeatureCheck }
  | { type: "spec-suggested"; requestId?: string; at: number; id: string; title: string; body: string }
  | { type: "spec-suggestion-resolved"; at: number; id: string; savedPath?: string }
  | { type: "spec-selected"; at: number; documents: SpecificationFile[] }
  | ({ type: "proposed"; requestId?: string; requirements?: PlanRequirement[]; at: number; role: string; shape: Shape; title: string; summary: string; milestones: PlannedMilestone[] } & ({ minutes: number } | { days: number }))
  /** The owner changed the proposal before approving it. */
  | { type: "plan-edited"; at: number; milestones: PlannedMilestone[]; deadline?: string; daysLeft?: number }
  /** The owner approved it. `branch` is the project branch, made at `base`, where finished work is merged. */
  | { type: "approved"; at: number; branch: string; base: string; repository?: string }
  /** An engineer started a task on its own branch, checked out in `worktree`, from `base`. */
  | { type: "task-started"; at: number; task: string; role: string; branch: string; worktree: string; base: string }
  /** It handed its change to the reviewers: everything from `base` to `sha`. */
  | { type: "submitted"; at: number; task: string; role: string; sha: string; base: string; message: string; summary: string; files: FileChange[]; answers?: { item: number; fixed: boolean; why?: string }[] }
  /** A review round began: each reviewer checks `sha` against these items of its checklist. */
  | { type: "round-started"; at: number; task: string; round: number; sha: string; reviewers: { role: string; checks: string[] }[] }
  | { type: "reviewed"; at: number; task: string; round: number; role: string; checks: CheckResult[] }
  /** The round closed with this one list for the engineer. `role` settled it, where two reviewers' items met. */
  | { type: "list-sent"; at: number; task: string; round: number; items: ListEntry[]; role?: string }
  /** Every check was met, or the owner chose to merge as it is with `waived` checks not met. */
  | { type: "merged"; at: number; task: string; sha: string; into: string; waived?: number }
  /** It could not be merged: these files changed on the project branch too. It went back to the engineer. */
  | { type: "merge-conflict"; at: number; task: string; files: string[] }
  | { type: "task-blocked"; at: number; task: string; why: string }
  /** The owner dropped the change: the task is back on the plan, not started. */
  | { type: "task-dropped"; at: number; task: string }
  /** A task that was held up is picked up again, where it stood: building, fixing its list, or in review. */
  | { type: "task-resumed"; at: number; task: string; to: "active" | "fixing" | "review"; role?: string }
  | { type: "decision-raised"; amendment?: import("@shiproom/protocol").RequirementAmendment; at: number; id: string; role: string; kind: Decision["kind"]; title: string; question: string; context: string; options: DecisionOption[]; impact?: ImpactEstimate; recommended: string; task?: string }
  | { type: "decided"; at: number; id: string; option: string; assumptions?: Record<string, number> };

/** What the owner set that belongs to no project. */
export type Setting =
  | { type: "team-speed"; at: number; speed: import("@shiproom/protocol").TeamSpeed }
  | { type: "provider-mode"; at: number; provider: "claude" | "codex"; mode: import("@shiproom/protocol").CodeMode }
  | { type: "autonomy"; at: number; what: string; rule: Rule }
  | { type: "template-set"; at: number; template: AgentTemplate }
  | { type: "template-removed"; at: number; id: string }
  | { type: "opened"; at: number; id: string };

// ---------- reading a log back ----------
// A log is a file on the owner's machine: it may have been cut short, edited, or written by a later version.
// An entry is used only if it is a fact with every field of the right kind; anything else is counted and left out.
type Check = (x: unknown) => boolean;
const text: Check = (x) => typeof x === "string";
const name: Check = (x) => typeof x === "string" && x !== "";
const count: Check = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const flag: Check = (x) => typeof x === "boolean";
// A folder the engine starts a tool in: an absolute path, never a relative one or an option.
const folder: Check = (x) => typeof x === "string" && /^(\/|[A-Za-z]:[\\/])/.test(x);
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const oneOf = (...values: string[]): Check => (x) => typeof x === "string" && values.includes(x);
const maybe = (check: Check): Check => (x) => x === undefined || x === null || check(x);
const listOf = (each: Check): Check => (x) => Array.isArray(x) && x.every(each);
const shaped = (fields: Record<string, Check>): Check => (x) => record(x) && Object.entries(fields).every(([k, check]) => check(x[k]));

const kind = oneOf("orchestrator", "lead", "implementor", "reviewer");
const level = oneOf("read", "ask", "auto", "full");
const vendor = isProviderId;
const person = { id: name, name: text, title: text, kind, focus: text, provider: vendor, model: text, trigger: text, rules: listOf(text), checks: listOf(text) };
const member = shaped({ ...person, templateId: maybe(text), reasoning: maybe(text) });
const template = shaped({ ...person, authority: oneOf("read", "worktree", "talk"), group: oneOf("Leadership", "Build", "Review", "Quality", "Operations"), summary: text });
const usage = shaped({ input: count, output: count, cacheRead: count, cacheWrite: count });
const estimate = shaped({ hours: count, usd: count, basis: text });
const task = shaped({ requirements: maybe(listOf(name)), minutes: maybe(count), id: name, title: text, detail: text, owner: name });
const milestone = shaped({ due: maybe(text), id: name, title: text, tasks: listOf(task) });
const diffLine = shaped({ n: maybe(count), kind: oneOf("ctx", "add", "del", "hunk"), s: text });
const fileChange = shaped({ path: name, add: count, del: count, diff: listOf(diffLine), cut: maybe(count) });
const checkResult = shaped({ check: text, met: flag, why: maybe(text), where: maybe(text), later: maybe(estimate) });
const listEntry = shaped({ text, where: maybe(text), from: listOf(text), checks: listOf(text), how: oneOf("single", "merged", "settled"), ruling: maybe(text), later: maybe(estimate) });
const option = shaped({ id: name, label: text, detail: text, tradeoff: text, unknownImpact: maybe(text), figures: maybe(value => misfit(decisionFigures, value) === null) });
const answer = shaped({ item: count, fixed: flag, why: maybe(text) });
const sha = (x: unknown) => typeof x === "string" && /^[0-9a-f]{7,64}$/.test(x);
const attachment = shaped({ id: name, name: text, type: text, size: count, url: maybe(text), projectPath: maybe(text) });

const checkout = shaped({ repository: maybe(name), parent: name, branch: name, baseBranch: name, baseCommit: sha });
const FACTS: { [T in Fact["type"]]: Record<Exclude<keyof Extract<Fact, { type: T }>, "type" | "at">, Check> } = {
  "created": { id: name, name: text, repo: text, folder, fresh: flag, team: listOf(member), permission: maybe(level), parent: maybe(name), checkout: maybe(checkout) },
  "session-checkout": { folder, checkout, permission: level },
  "session-named": { title: name },
  "session-archived": { archived: flag },
  "owner-said": { id: name, text, attachments: maybe(listOf(attachment)) },
  "session-started": { role: name, session: name, model: text, paidBy: oneOf("subscription", "api-key", "unknown"), version: maybe(text), provider: maybe(isProviderId), folder: maybe(folder), level: maybe(level), codeMode: maybe(oneOf("on", "off")) },
  "told": { role: name, text },
  "catch-estimated": { id: name, later: estimate },
  "progress-finding": { role: name, task: name, id: name, text },
  "agent-said": { role: name, id: name, text },
  "tool-used": { role: name, tool: text, what: text, ok: flag },
  "refused": { role: name, tool: text, why: text },
  "turn-finished": { role: name, usage, costUsd: maybe(count), interrupted: flag },
  "turn-failed": { role: name, why: text },
  "member-set": { member },
  "member-removed": { role: name },
  "paused": { paused: flag },
  "review-mode-set": { mode: oneOf("handoff", "continuous") },
  "permission-set": { level },
  "permission-asked": { role: name, request: name, tool: text, what: text, why: maybe(text), canRemember: flag, questions: maybe(isQuestions) },
  "request-expired": { request: name },
  "permission-answered": { request: name, allowed: flag, remember: flag, answers: maybe(isAnswers) },
  "feature-check": { check: shaped({ revision: maybe(count), run: x => typeof x === "string" && /^[1-9]\d{0,15}$/.test(x), requirement: name, wording: name, sha: x => typeof x === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x), role: name, reviewer: name, status: oneOf("checking", "verified", "failed", "unverified"), evidence: maybe(text) }) },
  "spec-suggested": { requestId: maybe(name), id: name, title: name, body: name },
  "spec-suggestion-resolved": { id: name, savedPath: maybe(name) },
  "view-read": { view: oneOf("briefing", "agents", "changes", "plan", "decisions", "catches", "team", "settings") },
  "spec-selected": { documents: listOf(shaped({ path: name, content: text, digest: name, commit: maybe(name), blob: maybe(name) })) },
  "proposed": { requestId: maybe(name), requirements: maybe(listOf(shaped({ id: name, text: name, decisionIds: maybe(listOf(name)), sourceQuote: maybe(name), sourcePath: maybe(name) }))), role: name, shape: oneOf("ticket", "milestone", "plan"), title: text, summary: text, milestones: listOf(milestone) },
  "plan-edited": { milestones: listOf(milestone), deadline: maybe(text), daysLeft: maybe(count) },
  "approved": { branch: name, base: sha, repository: maybe(folder) },
  "task-started": { task: name, role: name, branch: name, worktree: folder, base: sha },
  "submitted": { task: name, role: name, sha, base: sha, message: text, summary: text, files: listOf(fileChange), answers: maybe(listOf(answer)) },
  "round-started": { task: name, round: count, sha, reviewers: listOf(shaped({ role: name, checks: listOf(text) })) },
  "reviewed": { task: name, round: count, role: name, checks: listOf(checkResult) },
  "list-sent": { task: name, round: count, items: listOf(listEntry), role: maybe(name) },
  "merged": { task: name, sha, into: name, waived: maybe(count) },
  "merge-conflict": { task: name, files: listOf(text) },
  "task-blocked": { task: name, why: text },
  "task-dropped": { task: name },
  "task-resumed": { task: name, to: oneOf("active", "fixing", "review"), role: maybe(name) },
  "decision-raised": { amendment: maybe(shaped({ id: name, before: name, after: name, accept: name })), id: name, role: name, kind: oneOf("clarification", "architecture", "scope", "product", "deadline", "security", "review"), title: text, question: text, context: text, options: listOf(option), impact: maybe(x => misfit(impactEstimateSchema, x) === null), recommended: text, task: maybe(text) },
  "decided": { id: name, option: name, assumptions: maybe(isDecisionAssumptions) },
};
const SETTINGS: { [T in Setting["type"]]: Record<Exclude<keyof Extract<Setting, { type: T }>, "type" | "at">, Check> } = {
  "team-speed": { speed: oneOf("provider", "standard", "fast") },
  "provider-mode": { provider: oneOf("claude", "codex"), mode: oneOf("default", "on", "off") },
  "autonomy": { what: name, rule: oneOf("free", "review", "ask") },
  "template-set": { template },
  "template-removed": { id: name },
  "opened": { id: text },
};

const reader = <T>(kinds: Record<string, Record<string, Check>>) => (x: unknown): x is T =>
  record(x) && typeof x.type === "string" && Object.hasOwn(kinds, x.type) && count(x.at) && Object.entries(kinds[x.type]).every(([k, check]) => check(x[k]));
const fitsFact = reader<Fact>(FACTS);
export const isFact = (x: unknown): x is Fact => fitsFact(x) && (x.type !== "proposed" || ("minutes" in x ? Number.isFinite(x.minutes) && x.minutes >= 1 : "days" in x && count(x.days))) && (x.type !== "decision-raised" || !x.impact ||
  impactProblem(x.impact, x.options.map(o => o.id)) === null);
export const isSetting = reader<Setting>(SETTINGS);
