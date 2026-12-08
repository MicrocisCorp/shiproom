// The team: who is on it and what each member may do.

// The vendor whose CLI runs an agent. Every vendor has the same standing: nothing in Shiproom prefers one.
export type ProviderId = string;
export const isProviderId = (id: unknown): id is ProviderId =>
  typeof id === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(id) && !Object.hasOwn(Object.prototype, id);

// A member's part of the team. In code the Project Lead is "orchestrator" and the Architect is "lead";
// neither word is shown to the owner.
export type RoleKind = "orchestrator" | "lead" | "implementor" | "reviewer";

// What a member may do: talk with the owner, edit code in its own worktree, or read and review.
export type Authority = "read" | "worktree" | "talk";

// A ready-made team member from a role pack. A template only seeds a new agent; editing an agent never
// changes the template.
export interface AgentTemplate {
  id: string;
  name: string; // the alias the user gives this agent; empty until they choose one
  title: string;
  kind: RoleKind;
  group: "Leadership" | "Build" | "Review" | "Quality" | "Operations";
  summary: string;
  focus: string;
  provider: ProviderId;
  model: string;
  authority: Authority;
  trigger: string;
  rules: string[];
  checks: string[];
}

// What an agent may do follows from its part of the team; it is never a setting (decision 6). The Project Lead
// talks, an engineer edits its own worktree, and a reviewer (the Architect included) reads and reviews and
// never changes code: a reviewer that could edit would be checking its own work.
export const accessOf = (kind: RoleKind): Authority => (kind === "orchestrator" ? "talk" : kind === "implementor" ? "worktree" : "read");

// How freely the members that may change code act on a project, as the owner sets it, in the vendors' own
// terms (decision 6b): only read; change the project and ask before anything beyond it; let the tool's own
// reviewer decide what needs asking; or act without asking at all.
export type Permission = "read" | "ask" | "auto" | "full";
export const PERMISSIONS: readonly Permission[] = ["read", "ask", "auto", "full"];
/** Where a new project starts. */
export const NEW_PROJECT_PERMISSION: Permission = "ask";
/** What a member may do on a project at that level. A reviewer only ever reads, whatever the project's level. */
export const permissionFor = (authority: Authority, level: Permission): Permission => (authority === "read" ? "read" : level);
