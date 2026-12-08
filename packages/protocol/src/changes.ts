// "What changed" records: every visible change with its before and after, and where it came from.
import type { TradeoffSpec } from "@shiproom/tradeoff";

export type ChangeKind = "ui" | "flow" | "architecture" | "stack" | "behaviour";

export type Screen = "home-grid" | "home-next" | "reader-drift" | "reader-sync";
export interface StackItem { label: string; state?: "removed" | "added" | "same" }

export type Visual =
  | { type: "phone"; screen: Screen; caption: string }
  | { type: "mermaid"; source: string; caption: string }
  | { type: "stack"; items: StackItem[]; caption: string };

export interface ChangeRecord {
  id: string;
  kind: ChangeKind;
  title: string;
  summary: string;
  agent: string; // role title
  agentKind: "implementor" | "reviewer" | "lead" | "orchestrator";
  agentId: string;
  model: string;
  task: string;
  branch: string;
  worktree: string;
  status: "merged" | "in review" | "in progress" | "decided";
  reviewedBy: string[];
  time: string;
  before: Visual;
  after: Visual;
  measured: TradeoffSpec; // the agent's measured numbers, rendered with the same component as trade-offs
  adr?: string;
}
