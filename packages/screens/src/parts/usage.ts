// An agent's usage, as the screens show it. With real agents it is what each tool reported, and the share of
// the plan is left out: vendors don't publish a subscription's quota, so there is nothing to divide by.
// ESTIMATE: where a script stands in for the agents there are no reports, so tokens are worked out from the
// number of turns and the share from a round figure for each plan.
import type { ProviderId } from "@shiproom/domain";
import type { Role } from "@shiproom/protocol";

const PLAN_WINDOW_TOKENS: Record<ProviderId, number> = { claude: 18_000_000, codex: 14_000_000, gemini: 30_000_000 };
export interface AgentUsage { tokens: number; share: number | null; costUsd: number | null }
export function agentUsage(r: Pick<Role, "turns" | "provider" | "kind" | "used">, scripted: boolean): AgentUsage {
  if (!scripted) return { tokens: r.used?.tokens ?? 0, share: null, costUsd: r.used?.costUsd ?? null };
  const perTurn = r.kind === "implementor" ? 11_500 : r.kind === "orchestrator" ? 6_200 : 8_400;
  const tokens = r.turns * perTurn;
  return { tokens, share: PLAN_WINDOW_TOKENS[r.provider] ? tokens / PLAN_WINDOW_TOKENS[r.provider] : null, costUsd: null };
}
export const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n > 0 && n < 1000 ? String(n) : `${Math.round(n / 1000)}k`);
// What goes beside the tokens: "≈3%" where the share is an estimate, "about $0.04" where the tool gave a cost.
export const usageNote = (u: AgentUsage) => (u.share !== null ? `≈${Math.max(1, Math.round(u.share * 100))}%` : u.costUsd !== null && u.tokens > 0 ? (u.costUsd < 0.01 ? "under $0.01" : `about $${u.costUsd.toFixed(2)}`) : "");
