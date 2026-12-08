// The provider port: everything an engine may ask of a vendor's tool, and everything it is told.
//
// An engine never knows which vendor it is talking to. It asks what is installed, starts a session for a
// member of the team, talks to it, and is told what happens in one shape (AgentEvent). Whatever only some
// vendors can do is a capability the engine asks about first and never assumes (docs/adr/0003).
import type { ProviderId } from "@shiproom/domain";
import type { AgentEvent, ProviderAnswers, Model, Provider, SessionSpec } from "@shiproom/protocol";

/** What only some vendors' tools can do. */
export type Capability =
  | "resume" // carry on an earlier session, so the agent remembers it
  | "interrupt" // stop a turn that is running
  | "cost" // an estimate of a turn's cost in dollars
  | "usage-window" // how much of the plan's usage window is used
  | "commands" // reads the project by running commands, in a sandbox that lets them only read
  | "permission-requests"; // ask the host before doing something its permission does not cover

export interface AgentProvider {
  readonly id: ProviderId;
  /** The models this tool offers, with the reasoning levels each takes. */
  readonly models: Model[];
  has(capability: Capability): boolean;
  /** What is on this machine: installed or not, signed in or not, which version and plan. Starts no model. */
  detect(): Promise<Provider>;
  /**
   * Starts a session. It returns at once; the tool is started when the first message is sent, and everything
   * it does is told to `report`, in order. A session that could not start reports `closed` and nothing else.
   */
  start(spec: SessionSpec, report: (event: AgentEvent) => void): AgentSession;
}

export interface AgentSession {
  /** Says something to the agent. Said while it is still answering, it is taken up next. */
  send(text: string): void;
  /** Stops the turn that is running. The session stays open. */
  interrupt(): void;
  /** Answers a `permission-asked`. `remember` lets the answer stand for the rest of the session, where it can. */
  answer(request: string, allow: boolean, why?: string, remember?: boolean, answers?: ProviderAnswers): void;
  /** Ends the session. Nothing is reported after `closed`. */
  close(): void;
}
