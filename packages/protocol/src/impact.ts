// An impact check: what a change the owner asked for would cost, in numbers, before anything is done.
import type { TradeoffSpec } from "@shiproom/tradeoff";

export type Tone = "good" | "neutral" | "warn" | "bad";
export type Verdict = "push-back" | "caution" | "go";

export interface Metric { label: string; value: string; sub: string; tone: Tone }
export interface Risk { text: string; likelihood: "High" | "Medium" | "Low"; effect: string }
export interface Alternative { id: string; label: string; detail: string; numbers: string; recommended?: boolean; projected: string; deltaDays: number }

export interface Impact {
  id: string;
  seq?: number;
  request: string;
  status: "assessing" | "pending" | "confirmed" | "alternative" | "cancelled";
  chosen?: string;
  verdict: Verdict;
  stance: string;
  metrics: Metric[];
  changes: string[];
  risks: Risk[];
  alternatives: Alternative[];
  basis: string[];
  asIsProjected: string;
  asIsDeltaDays: number;
  newDeadline?: string;
  time: string;
  model?: TradeoffSpec; // the Architect's numbers per option, shown with the same component as every trade-off
}
