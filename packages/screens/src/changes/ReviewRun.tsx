// A change's review round, laid out like GitHub's checks list: the round and the commit it checks, where the
// round stands (review, one list, one fix, re-check), one row per reviewer with its own checklist, and the
// single list the Full-Stack Engineer received once the round closed.
import { type ReactNode } from "react";
import { ChevronRight, X, Check, CircleSlash, Clock, GitCommitHorizontal, ScanEye } from "lucide-react";
import type { CheckState, ListItem, Review, ReviewerRun } from "@shiproom/protocol";
import { MAX_ROUNDS, summary } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { useOpen } from "../shell/links";
import { Rich } from "@shiproom/catalog";
import { Star } from "@shiproom/design";
import { MemberLabel, responseTint, RoleAvatar } from "../parts/identity";

const icon: Record<CheckState, ReactNode> = {
  pass: <Check size={14} className="shrink-0 text-ok" />,
  fail: <X size={14} className="shrink-0 text-risk" />,
  running: <ScanEye size={14} className="breathe shrink-0 text-warn" />,
  queued: <Clock size={14} className="shrink-0 text-fg-3" />,
  skip: <CircleSlash size={14} className="shrink-0 text-fg-3" />,
};
const word: Record<CheckState, string> = { pass: "Met", fail: "Not met", running: "Checking…", queued: "Queued", skip: "Skipped" };

function reviewerLine(r: ReviewerRun, rv: Review) {
  const f = r.checks.filter((c) => c.state === "fail").length;
  if (r.state === "queued") return { state: "queued" as CheckState, text: rv.round > 1 ? "Re-check queued" : "Queued" };
  if (r.state === "running") return { state: "running" as CheckState, text: "Reviewing" };
  if (rv.round > 1 && !rv.ran.includes(r.roleId)) return { state: "pass" as CheckState, text: "From round 1" };
  return { state: (f ? "fail" : "pass") as CheckState, text: f ? `${f} not met` : "Passed" };
}

// Where the round stands, in words.
function standing(rv: Review, s: ReturnType<typeof summary>, engineer: string, settler: string): { state: CheckState; text: string; detail: string } {
  const items = `${rv.list.length} item${rv.list.length === 1 ? "" : "s"}`;
  switch (rv.stage) {
    case "reviewing": return rv.round === 1
      ? { state: "running", text: "Review round 1", detail: `${s.done} of ${s.ran} reviewers reported` }
      : { state: "running", text: `Round ${rv.round} · re-checking only what was not met`, detail: `${s.done} of ${s.ran} done` };
    case "settling": return { state: "running", text: `Round ${rv.round} closed`, detail: `The ${settler} is merging overlapping items into one list` };
    case "fixing": return { state: "fail", text: `Round ${rv.round} closed · ${s.failed} not met`, detail: `Sent once to the ${engineer} as one list of ${items}${(rv.limit ?? MAX_ROUNDS) > MAX_ROUNDS ? `, in the extra round you allowed` : ""}` };
    case "owner": return { state: "fail", text: `Still not met after round ${rv.round}`, detail: "No further round: waiting for your decision" };
    case "met": return rv.waived
      ? { state: "skip", text: "Merging on your decision", detail: `${rv.waived} check${rv.waived === 1 ? "" : "s"} not met, on the plan as a follow-up` }
      : { state: "pass", text: `Round ${rv.round}`, detail: `${s.passed} checks passed` };
  }
}

const itemState: Record<ListItem["state"], { label: string; cls: string; icon: ReactNode }> = {
  sent: { label: "Being fixed", cls: "text-accent", icon: <span className="grid h-[14px] w-[14px] shrink-0 place-items-center text-accent"><Star /></span> },
  fixed: { label: "Fixed · re-checking", cls: "text-warn", icon: icon.running },
  met: { label: "Met", cls: "text-ok", icon: icon.pass },
  unmet: { label: "Still not met", cls: "text-risk", icon: icon.fail },
};

export function ReviewRun({ csId, compact }: { csId: string; compact?: boolean }) {
  const { mission: m } = useStore();
  const openLink = useOpen();
  const rv = m.reviews[csId];
  if (!rv?.reviewers.length) return null;
  const s = summary(rv);
  const engineer = m.team.find((r) => r.kind === "implementor")?.title ?? "Full-Stack Engineer";
  const settler = (m.team.find((r) => r.kind === "lead") ?? m.team.find((r) => r.kind === "orchestrator"))?.title ?? "Project Lead";
  const taskId = m.changeSets.find(c => c.id === csId)?.task.split(" ")[0];
  const decisionId = m.milestones.flatMap(ms => ms.tasks).find(t => t.id === taskId)?.waitsOn?.decision ?? m.decisions.find(d => d.id === `review-${csId}` && !m.answers[d.id])?.id;
  const now = standing(rv, s, engineer, settler);
  return (
    <div className={compact ? "briefing-review" : "px-2"}>
      <div className="py-1 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {icon[now.state]}
          <span className="text-fg">{now.text}</span>
          <span className="text-fg-2">· {now.detail}</span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-mono text-[12px] text-fg-3" title="The commit every reviewer in this round checks"><GitCommitHorizontal size={12} />{rv.sha}</span>
          {rv.stage === "owner" && decisionId
            ? <button className="shrink-0 text-warn underline decoration-current/40 underline-offset-2 hover:decoration-current" onClick={() => openLink(`need:${decisionId}`)}>Decide</button>
            : s.failed > 0 && !rv.waived && <span className="shrink-0 text-risk">Blocks merge</span>}
        </div>
      </div>
      {rv.reviewers.map((r) => {
        const line = reviewerLine(r, rv);
        const role = m.team.find((x) => x.id === r.roleId);
        const pending = r.state === "running" && m.events.some(e => e.approval?.role === r.roleId && e.approval.state === "waiting");
        return (
          <details key={r.roleId} open={r.state === "done"} className={compact ? "group" : "agent-response group mt-1"} style={compact ? undefined : responseTint(role?.templateId ?? r.roleId)}>
            <summary className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs cursor-pointer ${compact ? "py-0.5" : "px-2 py-1.5"}`}>
              <ChevronRight size={13} className="shrink-0 text-fg-3 transition group-open:rotate-90" />
              {role && <RoleAvatar role={{ id: role.templateId ?? role.id, kind: role.kind }} bare />}
              <span className="text-fg"><MemberLabel title={r.title} role={role} model={r.model} /></span>
              <span className={`ml-auto ${r.state === "done" && rv.ran.includes(r.roleId) ? "group-open:hidden" : ""} ${pending ? "text-waiting" : line.state === "fail" ? "text-risk" : line.state === "pass" && !compact ? "text-ok" : "text-fg-2"}`}>{pending ? "Awaiting your answer" : line.text}</span>
            </summary>
              <ul className={compact ? "list-none" : "list-none pb-1.5"}>
                {r.checks.filter((c) => c.state !== "skip").sort((a, b) => Number(b.state === "fail") - Number(a.state === "fail")).map((c) => (
                  <li key={c.text} data-check={`${csId}:${c.text}`} className={`flex items-start gap-1.5 py-0.5 text-xs ${compact ? "" : "pl-[27px] pr-2"}`}>
                    <span role="img" aria-label={word[c.state]} title={word[c.state]}>{compact && c.state === "pass" ? <Check size={14} className="text-fg-3" /> : icon[c.state]}</span>
                    <div className="min-w-0 flex-1">
                      {c.why ? <details>
                        <summary className="list-none cursor-pointer text-fg hover:underline [&::-webkit-details-marker]:hidden" title="Show or hide evidence">{c.text}</summary>
                        <div className="mt-1 text-fg-2"><Rich text={c.why} /></div>
                      </details> : c.text}
                    </div>
                  </li>
                ))}
              </ul>
          </details>
        );
      })}
      {rv.stage !== "settling" && rv.list.length > 0 && (
        <div className="mt-2">
          <div className={`pb-1 pt-2 text-xs text-fg-2 ${compact ? "" : "px-3"}`}>
            Fixes for the {engineer} · {rv.list.length}
          </div>
          <ol className="list-none pb-2">
            {rv.list.map((it, i) => (
              <li key={i} className={`flex items-start gap-1.5 py-1 text-xs ${compact ? "" : "px-3"}`}>
                {compact && it.state === "met" ? <Check size={14} className="shrink-0 text-fg-3" /> : itemState[it.state].icon}
                <span className="min-w-0 flex-1">
                  <span className="text-fg">{it.text}</span>
                  <span className="block text-fg-3">
                    {it.from.join(" + ")}
                    {it.how === "merged" && " · same cause, merged into one item"}
                    {it.how === "settled" && " · asked for opposite things"}
                    {it.where && <> · <button className="font-mono text-[12px] underline decoration-current/30 underline-offset-2 hover:text-fg" onClick={() => openLink(`file:${it.where}`)}>{it.where}</button></>}
                  </span>
                  {it.ruling && <span className="block text-fg-2">{settler} settled it: {it.ruling}</span>}
                </span>
                <span className={compact && it.state === "met" ? "sr-only" : `shrink-0 ${itemState[it.state].cls}`}>{itemState[it.state].label}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
