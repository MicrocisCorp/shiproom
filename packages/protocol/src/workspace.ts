// Everything the screens are shown, as one value. The engine hands out a new one after every change, and
// nothing in it is ever edited in place, so two of them can be compared by identity.
import type { AgentTemplate } from "@shiproom/domain";
import type { Model, Provider } from "./agents";
import type { MissionState, Rule } from "./project";

// Something the owner must be told that belongs to no project: a save that failed, a tool that was updated.
// A new notice has a new id, so the same words said twice are still shown twice.
export interface Notice { id: number; text: string }

export interface Workspace {
  sessionsEnabled?: boolean;
  sessionJobs?: string[];
  missions: MissionState[]; // the owner's projects, newest first
  open: string; // the project the owner last looked at, so a relaunch returns there ("" when there is none)
  teamSpeed?: import("./session").TeamSpeed;
  providerModes?: import("./session").ProviderModes;
  autonomy: Record<string, Rule>; // what agents may do without asking
  templates: AgentTemplate[]; // the agent library
  providers: Provider[]; // the vendors' tools on this Mac
  models: Model[]; // the models those tools offer
  notice: Notice | null;
  demo: boolean; // a sandbox of sample projects: nothing in it is saved
  scripted: boolean; // a script stands in for the agents: nothing here was said or done by a model
  runsTeam: boolean; // the engine runs every agent on a team; when false, only the Project Lead ever runs
}

// What agents may do without asking, until the owner says otherwise.
export const DEFAULT_AUTONOMY: Record<string, Rule> = {
  "Edit code in its own worktree": "free", "Run tests, builds and the simulator": "free", "Add or upgrade a dependency": "review",
  "Merge work into the project branch once every check is met": "free", "Change architecture": "ask", "Change the plan, scope or deadline": "ask",
  "Push, publish or deploy anywhere": "ask",
};
