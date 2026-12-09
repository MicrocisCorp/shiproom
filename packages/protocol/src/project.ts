import type { ProviderQuestion, ProviderAnswers } from "./questions";
// A project as the screens see it: its plan, its team, what was said and decided, its changes and reviews.
import type { Catch, Permission } from "@shiproom/domain";
import type { TradeoffSpec } from "@shiproom/tradeoff";
import type { Role } from "./agents";
import type { ChangeRecord } from "./changes";
import type { DiffLine } from "./evidence";
import type { Impact } from "./impact";
import type { Commit } from "./repo";
import type { Reviews } from "./reviews";

export interface DecisionOption {
  id: string;
  label: string;
  detail: string;
  tradeoff: string;
  unknownImpact?: string;
  figures?: { metric: string; value: number; unit: string; kind: "measured" | "estimated"; basis: string }[];
}

export interface Decision {
  amendment?: RequirementAmendment;
  id: string;
  kind: "clarification" | "architecture" | "scope" | "product" | "deadline" | "security" | "review";
  title: string;
  question: string;
  context: string;
  options: DecisionOption[];
  recommended: string;
  raisedBy: string;
  supportedBy?: string[];
  blocks: string;
  waiting: string;
  time?: string;
  seq?: number; // where it sits in the Briefing when it was raised during the session
  at?: number; // when it was raised, in milliseconds, where the engine keeps real time
  urgent?: boolean;
  model?: TradeoffSpec; // the numbers behind the recommendation, built by the agent that raised it
}

/** Something an agent asked the owner to allow, and what came of it. */
export interface Approval {
  /** The tool's own id for the request, to answer it by. */
  request: string;
  /** The member that asked. */
  role: string;
  /** What kind of thing it wants to do, in the tool's words ("Bash", "Command", "Edit"), and to what. */
  tool: string;
  what: string;
  /** Its own reason, where it gave one. */
  why?: string;
  /** The answer can stand for the rest of the session. */
  canRemember: boolean;
  questions?: ProviderQuestion[];
  answers?: ProviderAnswers;
  /** Waiting for the owner; allowed (once, or for the session); denied; or no longer asked, because the turn ended. */
  state: "waiting" | "allowed" | "allowed-always" | "denied" | "expired";
}

export interface FeedItem {
  id: string;
  blockedTask?: string;
  approval?: Approval; // on an "approval" entry
  attachments?: { id: string; name: string; type: string; size: number; url?: string; content?: string; projectPath?: string }[];
  seq?: number;
  kind: "team-stop" | "briefing" | "progress-review" | "agent-update" | "update" | "decision" | "guard" | "milestone" | "you" | "reply" | "approval";
  time: string;
  at?: number; // when it happened, in milliseconds, where the engine keeps real time
  from: string;
  title?: string;
  body: string;
  bullets?: string[];
  decisionId?: string;
  links?: { label: string; view: View }[];
}

export interface PlanTask {
  requirements?: string[];
  waivedRequirements?: string[];
  requirementEvidence?: { revision?: number; requirement: string; reviewer: string; met: boolean; sha: string; round: number; why?: string; where?: string }[];
  pendingReviewers?: string[];
  branch?: string;
  detail?: string;
  id: string;
  title: string;
  owner: string;
  /** dropped: the owner decided not to merge it. Its work is kept on its branch. */
  state: "done" | "active" | "review" | "todo" | "blocked" | "dropped";
  note?: string;
  waitsOn?: { decision?: string; task?: string }; // what is holding this task, so every label can link to it
}

export interface Milestone {
  id: string;
  title: string;
  due: string;
  state: "done" | "active" | "todo";
  tasks: PlanTask[];
}

export interface HistoryEntry {
  assumptions?: Record<string, number>;
  decisionId?: string;
  id: string;
  date: string;
  kind: "decision" | "architecture" | "scope" | "deadline" | "guard";
  title: string;
  summary: string;
  by: string;
  result?: string;
}

export interface ReviewNote {
  role: string;
  line: number;
  severity: "high" | "medium" | "low" | "praise";
  text: string;
  // Lifecycle, like a GitHub review thread: what happened to this note, who decided, when.
  status?: "open" | "fixing" | "fixed" | "dismissed" | "deferred";
  failsCheck?: string;
  trail?: { at: string; who: string; what: string }[];
}

export interface ChangedFile {
  path: string;
  add: number;
  del: number;
  diff: DiffLine[];
  notes: ReviewNote[];
}

export interface ChangeSet {
  worktree?: string;
  id: string;
  at?: number; // when it was handed to review, where the engine keeps real time
  task: string;
  author: string;
  branch: string;
  state: "ready" | "changes-requested" | "reviewing";
  checks: { name: string; state: "pass" | "fail" | "running" }[];
  reviews: { role: string; verdict: "approve" | "changes" | "pending" | "comment" }[];
  files: ChangedFile[];
}

export interface Mission {
  id: string;
  name: string;
  goal: string;
  repo: string;
  deadline: string;
  daysLeft: number;
  projected: string;
  health: "on-track" | "at-risk" | "off-track" | "paused" | "done";
  progress: number;
  needsYou: number;
}

export type View = "briefing" | "agents" | "changes" | "plan" | "decisions" | "catches" | "team" | "settings";

// How big the Project Lead judges a request to be. A ticket is one task, a milestone is a handful of
// tasks towards one outcome, a plan is several milestones.
export type Shape = "ticket" | "milestone" | "plan";
// What the Project Lead expects a proposal to take.
export interface WorkEstimate { minutes?: number; days?: number; finish: string; span: string }

// ready: the team is set up and nothing is agreed yet; the owner tells the Project Lead what they want.
export type Phase = "ready" | "drafting" | "plan-review" | "active" | "done";
export interface PlanDelta { kind: "added" | "removed" | "changed" | "unblocked"; text: string; before?: string; after?: string }
export interface PlanRevision { id: string; seq?: number; version: number; date: string; title: string; by: string; why: string; link?: { view: View; label: string; anchor?: string }; deltas: PlanDelta[] }
export interface Brief { time: string; title: string; body: string; bullets: string[] }
export interface ChatLine { who: "you" | "orchestrator"; text: string; time: string }

export interface RequirementAmendment { id: string; before: string; after: string; accept: string }
export interface PlanRequirement { decisionIds?: string[]; revision?: number; id: string; text: string; sourceQuote?: string; sourcePath?: string }
export const requirementCheck = (r: PlanRequirement) => `${r.id} · ${r.text}`;
export interface FeatureCheck {
  revision?: number; run: string; requirement: string; wording: string; sha: string; role: string; reviewer: string;
  status: "checking" | "verified" | "failed" | "unverified"; evidence?: string;
}
export function currentFeatureCheck(m: MissionState, r: PlanRequirement) {
  const latest = m.featureChecks?.filter(c => c.requirement === r.id).at(-1);
  return latest && latest.wording === r.text && (latest.revision ?? 1) === (r.revision ?? 1)
    && (!m.assembledSha || latest.sha === m.assembledSha) ? latest : undefined;
}

export interface SessionCheckout {
  repository?: string; // Relative path when the chosen repo is inside the project folder.
  parent: string;
  branch: string;
  baseBranch: string;
  baseCommit: string;
}

export interface MissionState {
  sessionParent?: string;
  checkout?: SessionCheckout;
  sessionTitle?: string;
  archived?: boolean;
  sessionReview?: { head: string; patch: string; dirty: boolean };

  requestId?: string;
  assembledSha?: string;
  featureChecks?: FeatureCheck[];
  specSuggestions?: { requestId?: string; id: string; at: number; title: string; body: string; savedPath?: string; dismissed?: boolean }[];
  specification?: import("./specification").SpecificationFile[];
  requirements?: PlanRequirement[];
  meta: Mission;
  phase: Phase;
  brief: Brief | null;
  team: Role[];
  decisions: Decision[];
  answers: Record<string, string>;
  discussions: Record<string, ChatLine[]>;
  events: FeedItem[];
  milestones: Milestone[];
  changeSets: ChangeSet[];
  history: HistoryEntry[];
  paused: boolean;
  planNote: string;
  impacts: Impact[];
  changes: ChangeRecord[];
  planLog: PlanRevision[];
  unseen: View[];
  reviews: Reviews;
  catches?: Catch[]; // what one agent found in another's work, oldest first (absent in projects saved before this existed)
  repoLog?: Commit[]; // what is on the project branch: its commits and the merges the Project Lead made (newest first)
  branchLog?: Record<string, Commit[]>; // the commits on each agent's branch (newest first)
  fresh?: boolean; // the project started in an empty folder
  pendingProposalDecisions?: string[];
  proposal?: Shape; // what the Project Lead proposed for the first request
  hasRunningAgents?: boolean;
  reviewMode?: "handoff" | "continuous";
  permission?: Permission; // how freely the members that may change code act; absent where the engine does not run agents
  estimate?: WorkEstimate; // its estimate for that proposal
}

// What an agent may do without asking: freely, with a review after, or only once the owner says so.
export type Rule = "free" | "review" | "ask";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
// The size of a plan in words: "4 milestones, 13 tasks", or "3 tasks" when there is one milestone.
export const sizeOf = (m: Pick<MissionState, "milestones">) => {
  const tasks = plural(m.milestones.reduce((n, x) => n + x.tasks.length, 0), "task");
  return m.milestones.length > 1 ? `${plural(m.milestones.length, "milestone")}, ${tasks}` : tasks;
};
