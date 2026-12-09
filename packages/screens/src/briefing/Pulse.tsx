// The right rail ("Pulse"): what matters right now, readable without reading.
// Shape and colour carry the meaning; text only confirms it.
import type { ReactNode } from "react";
import { ArrowRight, Circle, Check, CircleDashed, Clock3, Eye, ClipboardCheck, Lock, MessageCircleQuestion, OctagonAlert, ShieldAlert, ShieldCheck, Timer } from "lucide-react";
import type { Milestone, MissionState, PlanTask, Role } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { tally, type Catch } from "@shiproom/domain";
import { fmtHours, fmtUsd } from "../catches/words";
import { markLinked } from "../shell/links";
import { MemberLabel, RoleAvatar, StateMark } from "../parts/identity";

const day = (d: string) => new Date(`${d} 2026 12:00`).getTime();
const DAY = 86400000;

function scrollTo(id: string) {
  markLinked(document.getElementById(id)?.firstElementChild ?? null);
}

export function renderTeamOverview(m: MissionState, scripted: boolean, needsYou: number) {
  const sections: ReactNode[] = [];
  if (m.phase === "active" || m.phase === "plan-review") {
    const estimate = m.estimate;
    if (estimate?.span && ((estimate.minutes ?? 0) > 0 || (estimate.days ?? 0) > 0)) {
      sections.push(<section key="estimate" className="text-xs text-fg-2">Estimated runtime · {estimate.span}</section>);
    }
    if (scripted && m.phase === "active" && m.meta.deadline && m.meta.projected && m.meta.projected !== "—") {
      sections.push(<DeadlineCard key="forecast" mission={m} />);
    }
  }
  if (needsYou) sections.push(<NeedsYou key="needs" />);
  if (m.catches?.length) sections.push(<Caught key="catches" catches={m.catches} />);
  const agents = m.team.filter(r => r.kind !== "orchestrator");
  if (agents.length) sections.push(<TeamPulse key="team" agents={agents} />);

  if (m.phase === "active") {
    const blocked = m.milestones.filter(ms => ms.state !== "done").flatMap(ms => ms.tasks).filter(t => t.state === "blocked");
    if (blocked.length) sections.push(<Blockers key="problems" blocked={blocked} />);
    const milestone = m.milestones.find(ms => ms.state === "active" && ms.tasks.length > 0);
    if (milestone) sections.push(<MilestoneBar key="milestone" ms={milestone} />);
  }

  return sections.length ? (
    <aside id="team-pulse" aria-label="Team overview" className="rail pulse !gap-0 !px-5 !py-4">
      {sections}
    </aside>
  ) : null;
}

function Heading({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <div className="mb-1.5 flex items-center gap-2">
      <h2 className="m-0 text-[14px] leading-5 font-semibold text-fg">{children}</h2>
      {count !== undefined && count > 0 && (
        <span className="text-2xs tabular-nums text-fg-3">{count}</span>
      )}
    </div>
  );
}

/* ---------- Caught so far: the totals, one click from the list ---------- */
function Caught({ catches }: { catches: Catch[] }) {
  const { dispatch } = useStore();
  const { total } = tally(catches);
  return (
    <section>
      <Heading count={total.count}>Caught so far</Heading>
      <button className="-mx-2 flex w-[calc(100%+16px)] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-fg-2 hover:bg-surface-2" onClick={() => dispatch({ type: "view", view: "catches" })}>
        <ShieldCheck size={14} className="shrink-0 text-ok" />
        <span className="min-w-0 flex-1">
          {total.estimated ? <><b className="font-semibold text-fg">{fmtHours(total.hours)}</b> and <b className="font-semibold text-fg">{fmtUsd(total.usd)}</b> in estimated rework</> : `${total.count} caught before merge`}
        </span>
        <ArrowRight size={12} className="shrink-0 text-fg-3" />
      </button>
    </section>
  );
}

/* ---------- 1. Deadline: a real timeline, not a sentence ---------- */
function DeadlineCard({ mission: m }: { mission: MissionState }) {
  const due = day(m.meta.deadline);
  const projected = day(m.meta.projected);
  const late = projected > due;
  const buffer = Math.round((due - projected) / DAY);
  const outcome = late ? `${-buffer} day${-buffer === 1 ? "" : "s"} late` : buffer === 0 ? "on the day" : `${buffer} day${buffer === 1 ? "" : "s"} early`;
  const fact = (k: string, v: string, tone?: string) => (
    <div className="min-w-0">
      <div className="text-2xs text-fg-3">{k}</div>
      <div className={`mt-0.5 truncate text-xs tabular-nums ${tone ?? "text-fg"}`}>{v}</div>
    </div>
  );
  return (
    <section>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${late ? "bg-warn" : "bg-ok"}`} />
        <span className="text-fg">{outcome}</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className={`h-full rounded-full ${late ? "bg-warn" : "bg-ok"}`} style={{ width: `${m.meta.progress * 100}%` }} />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        {fact("Progress", `${Math.round(m.meta.progress * 100)}%`)}
        {fact("Finishes", m.meta.projected, late ? "text-warn" : undefined)}
        {fact("Due", `${m.meta.deadline} · ${m.meta.daysLeft}d`)}
      </div>
    </section>
  );
}

/* ---------- 2. Needs you: each kind looks different and has its own action ---------- */
type NeedKind = "provider" | "impact" | "decision" | "approve";
const needStyle: Record<NeedKind, { icon: ReactNode; ring: string; tint: string; text: string; cta: string }> = {
  provider: { icon: <MessageCircleQuestion size={13} />, ring: "ring-warn/45", tint: "bg-warn-soft", text: "text-warn", cta: "Respond" },
  impact: { icon: <ShieldAlert size={13} />, ring: "ring-risk/40", tint: "bg-risk-soft", text: "text-risk", cta: "Confirm" },
  decision: { icon: <MessageCircleQuestion size={13} />, ring: "ring-warn/45", tint: "bg-warn-soft", text: "text-warn", cta: "Decide" },
  approve: { icon: <ClipboardCheck size={13} />, ring: "ring-accent/40", tint: "bg-accent-soft", text: "text-accent", cta: "Review" },
};

function NeedsYou() {
  const { mission: m, dispatch } = useStore();
  const items: { key: string; kind: NeedKind; title: string; age?: string; holds?: string; go: () => void }[] = [];
  for (const event of m.events) {
    const request = event.approval;
    if (request?.state !== "waiting") continue;
    const action = request.tool === "Run mcp_shiproom_report_review" ? "Review submission" : request.questions ? "Provider question" : "Permission request";
    items.push({ key: event.id, kind: "provider", title: `${event.from} · ${action}`, go: () => scrollTo(`need-${event.id}`) });
  }
  m.impacts.filter((x) => x.status === "pending").forEach((x) =>
    items.push({ key: x.id, kind: "impact", title: x.request, age: x.metrics[0]?.value, holds: x.metrics[1]?.value, go: () => scrollTo(`need-${x.id}`) }));
  if (m.phase === "plan-review") items.push({ key: "plan", kind: "approve", title: `Approve the ${m.proposal ?? "plan"}`, holds: "all work", go: () => dispatch({ type: "view", view: "plan" }) });
  m.decisions.filter((d) => !m.answers[d.id]).forEach((d) =>
    items.push({ key: d.id, kind: "decision", title: d.title, age: d.waiting, holds: /nothing/i.test(d.blocks) ? undefined : d.blocks.match(/\(([^)]+)\)/)?.[1] ?? "work", go: () => scrollTo(`need-${d.id}`) }));

  if (!items.length) return null;
  return (
    <section>
      <Heading count={items.length}>Needs you</Heading>
      <div className="flex flex-col">
        {items.map((it) => {
          const st = needStyle[it.kind];
          return (
            <button key={it.key} onClick={it.go}
              className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-surface-2">
              <span className={`shrink-0 ${st.text}`}>{st.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-2xs leading-4 wrap-anywhere text-fg">{it.title}</span>
                <span className="mt-0.5 flex items-center gap-2 text-2xs text-fg-3">
                  {it.age && <span className="inline-flex items-center gap-1"><Timer size={11} />{it.age}</span>}
                  {it.holds && <span className="inline-flex items-center gap-1"><Lock size={10} />{it.holds}</span>}
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-fg-2">{st.cta}<ArrowRight size={11} /></span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- 3. Team pulse: the role icon, a state word with a small mark, and a line on the work ---------- */
const statusWord = {
  working: { label: "Building", cls: "text-ok" },
  reviewing: { label: "Reviewing", cls: "text-accent" },
  waiting: { label: "Waiting", cls: "text-waiting" },
  blocked: { label: "Blocked", cls: "text-risk" },
  idle: { label: "Idle", cls: "text-fg-3" },
  stopped: { label: "Paused", cls: "text-fg-3" },
  completed: { label: "Completed", cls: "text-ok" },
};

function rosterActivity(role: Role, awaitingAnswer: boolean, paused: boolean): { status: keyof typeof statusWord; text: string } {
  if (awaitingAnswer) return { status: "waiting", text: "Awaiting your answer" };
  if (paused && (role.status === "working" || role.status === "reviewing")) {
    return { status: "stopped", text: role.task || "Paused" };
  }
  // A reviewer returns to idle as soon as it reports. Keep the check beside its completed work.
  if (role.status === "idle" && /^(Reviewed|Finished) \d+\.\d+$/.test(role.task)) {
    return { status: "completed", text: role.task };
  }
  return { status: role.status, text: role.task || statusWord[role.status].label };
}

function TeamPulse({ agents }: { agents: Role[] }) {
  const { mission: m, dispatch } = useStore();
  const order = { working: 0, reviewing: 1, waiting: 2, blocked: 2, stopped: 3, idle: 4 } as Record<string, number>;

  return (
    <section>
      <div className="flex items-center"><Heading>Team</Heading>
        <button className="mb-2.5 ml-auto text-2xs text-fg-3 hover:text-fg" onClick={() => dispatch({ type: "view", view: "agents" })}>Open terminals →</button>
      </div>
      <div className="flex flex-col">
        {[...agents].sort((a, b) => order[a.status] - order[b.status]).map((r) => {
          const awaitingAnswer = m.events.some(e => e.approval?.role === r.id && e.approval.state === "waiting");
          const { status, text } = rosterActivity(r, awaitingAnswer, m.paused);
          const { label, cls } = statusWord[status];
          const tone = status === "idle" && /^Waiting\b/.test(text) ? statusWord.waiting.cls : cls;
          return (
            <button key={r.id} onClick={() => dispatch({ type: "focus", kind: "agent", value: r.id, view: "agents" })}
              className={`agent-row agent-state-${status} -mx-2 mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-left`}>
              <RoleAvatar role={{ id: r.templateId ?? r.id, kind: r.kind }} />
              <span className="min-w-0 flex-1">
                <span className="pulse-member flex items-baseline gap-1 text-[13px] leading-[18px] font-medium text-fg">
                  <MemberLabel title={r.title} role={r} />
                </span>
                <span className={`mt-1 flex items-center gap-1.5 text-xs ${tone}`} title={text === label ? text : `${label} · ${text}`}>
                  {status === "completed" ? <Check size={12} className="shrink-0" aria-hidden /> :
                    status === "idle" ? <Clock3 size={12} className="shrink-0" aria-hidden /> : <StateMark status={status} />}
                  {!text.startsWith(label) && <span className="sr-only">{label}. </span>}
                  <span className="truncate">{text}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- 4. Blockers: only when there are any ---------- */
function Blockers({ blocked }: { blocked: PlanTask[] }) {
  const { dispatch } = useStore();
  return (
    <section>
      <Heading>Problems</Heading>
      <button onClick={() => dispatch({ type: "focus", kind: "task", value: blocked[0].id, view: "plan" })} className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2">
        <OctagonAlert size={13} className="shrink-0 text-warn" />
        <span className="flex-1 text-xs text-fg">{blocked.length} task{blocked.length > 1 ? "s" : ""} blocked</span>
        <span className="flex gap-1">{blocked.map((t) => <span key={t.id} className="font-mono text-2xs text-fg-3">{t.id}</span>)}</span>
      </button>
    </section>
  );
}

/* ---------- 5. Current milestone: a plain checklist, the way any task list looks ---------- */
const taskState: Record<PlanTask["state"], { icon: ReactNode; word: string; cls: string }> = {
  done: { icon: <Check size={13} />, word: "Done", cls: "text-fg-3" },
  active: { icon: <CircleDashed size={13} />, word: "In progress", cls: "text-fg-2" },
  review: { icon: <Eye size={13} />, word: "In review", cls: "text-fg-2" },
  blocked: { icon: <OctagonAlert size={13} />, word: "Blocked", cls: "text-warn" },
  todo: { icon: <Circle size={15} />, word: "Not started", cls: "text-fg-3" },
  dropped: { icon: <Circle size={15} />, word: "Dropped", cls: "text-fg-3" },
};

function MilestoneBar({ ms }: { ms: Milestone }) {
  const { mission: m, dispatch } = useStore();
  const done = ms.tasks.filter((t) => t.state === "done").length;
  return (
    <section>
      <Heading>Current milestone</Heading>
      <button className="text-left text-2xs leading-4 wrap-anywhere text-fg hover:text-accent hover:underline underline-offset-2" onClick={() => dispatch({ type: "focus", kind: "milestone", value: String(m.milestones.indexOf(ms) + 1), view: "plan" })}>
        {ms.title}
      </button>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[11.5px] leading-4 tabular-nums text-fg-2">
        <span>{done} of {ms.tasks.length} done</span>
        {ms.due && <span className="whitespace-nowrap">· Due {ms.due}</span>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-ok" style={{ width: `${(done / ms.tasks.length) * 100}%` }} />
      </div>
      <div className="mt-2 flex flex-col">
        {ms.tasks.map((t) => {
          const st = taskState[t.state];
          return (
            <div key={t.id} className="flex items-baseline gap-2 py-1 text-2xs">
              <span className={`shrink-0 self-start pt-0.5 ${st.cls}`}>{st.icon}</span>
              <div className="min-w-0 flex-1">
                <button onClick={() => dispatch({ type: "focus", kind: "task", value: t.id, view: "plan" })}
                  className={`text-left wrap-anywhere leading-4 hover:text-accent hover:underline underline-offset-2 ${t.state === "done" ? "text-fg-3" : "text-fg"}`}>{t.title}</button>
              </div>
              <span className={`shrink-0 text-[11.5px] leading-4 ${st.cls}`}>{st.word}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
