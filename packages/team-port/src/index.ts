// The team port (record 0008): the seam between the public engine, which runs every member's session and
// keeps the log, and a team engine, which decides who is handed what and when: a task to an engineer, a change
// to the reviewers, the one list back, a merge, a decision for the owner. A team engine never starts a tool,
// reads a log or touches a screen; it is told what happened and answers with facts and messages.
//
// The public engine runs without one: then only the Project Lead runs. The closed team engine implements it
// (record 0002), and only a composition root names it: it hands the team engine what it works with besides
// (the owner's repositories, a folder for worktrees) when it makes it.
import type { Fact, Project } from "@shiproom/log";
import type { Command, Role, ToolCall, ToolName } from "@shiproom/protocol";

/** What a member is told back when it calls one of its tools. `error` says the call did not do what it asked. */
export interface ToolReply { text: string; error?: boolean }

/** What the engine offers a team engine for one project. */
export interface Crew {
  /** The project as its facts say now. */
  project(): Project;
  /** Writes a fact down. From then on the project is what its facts say, the new one included. */
  record(fact: Fact): void;
  /**
   * Hands a member a message. Its session starts, or carries on, in `folder` (an engineer's worktree; the
   * project's folder when left out). Said while the member is answering, it is taken up next.
   */
  tell(member: string, text: string, folder?: string): void;
  /** Whether a member is answering, or has messages waiting. */
  busy(member: string): boolean;
  /** Ends a member's session after its turn. Its conversation is kept, to carry on later. */
  release(member: string): void;
  /** Tells the owner something that is not part of the project's record, in a line: why an approval did not go through. */
  notice(text: string): void;
  now(): number;
  /** Told about what went wrong that was not the owner's doing. */
  complain(what: string, error?: unknown): void;
}

/** How a member's turn ended. */
export type Ending = "finished" | "failed" | "stopped";

export interface Conductor {
  /** The tools a member is offered now. */
  tools(project: Project, member: Role): ToolName[];
  /** A member called one of its tools, checked against the tool's schema. What it returns is what the agent is told. */
  called(crew: Crew, member: string, call: ToolCall): Promise<ToolReply>;
  observed?(crew: Crew, fact: Fact): void;
  /** A member's turn is over. */
  ended(crew: Crew, member: string, how: Ending): void;
  /** One of the owner's commands about the team's work. Returns false when it is not one. */
  command(crew: Crew, command: Command): boolean;
  /** What the Project Lead has not been told yet about the team's work, said before the owner's next message to it. */
  news(crew: Crew): string | null;
  /**
   * Carry on with what was in flight: Shiproom `started` with this project, or the owner `unpaused` it. Only
   * the owner's resuming picks up again what was held for them.
   */
  resume(crew: Crew, why: "started" | "unpaused"): void;
  /** The project was removed from Shiproom: clear away what the team made outside it (worktrees). Branches stay. */
  removed(crew: Crew): Promise<void>;
}
