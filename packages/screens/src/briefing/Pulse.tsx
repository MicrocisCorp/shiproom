// The right rail ("Pulse"): what matters right now, readable without reading.
// Shape and colour carry the meaning; text only confirms it.
import type { ReactNode } from "react";
import { ArrowRight, Circle, Check, CircleDashed, Eye, ClipboardCheck, Lock, MessageCircleQuestion, OctagonAlert, Repeat, ShieldAlert, ShieldCheck, Timer } from "lucide-react";
import type { PlanTask } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { tally } from "@shiproom/domain";
import { fmtHours, fmtUsd } from "../catches/words";
import { markLinked } from "../shell/links";
import { MemberLabel, RoleAvatar, StateMark } from "../parts/identity";
import { talking, talkingWord } from "../parts/standing";

const day = (d: string) => new Date(`${d} 2026 12:00`).getTime();
const DAY = 86400000;

function scrollTo(id: string) {
  markLinked(document.getElementById(id)?.firstElementChild ?? null);
}

export function Pulse() {
  const { mission: m } = useStore();
  return (
    <aside id="team-pulse" aria-label="Team overview" className="rail pulse !gap-0 !px-5 !py-4">
      <DeadlineCard />
      <NeedsYou />
      <Caught />
      {m.phase === "active" && <TeamPulse />}
      {m.phase === "active" && <Blockers />}
      <MilestoneBar />
    </aside>
  );
}

function Heading({ children, count }: { children: ReactNode; count?: number; tone?: "warn" }) {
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
function Caught() {
  const { mission: m, dispatch } = useStore();
  const catches = m.catches ?? [];
  if (!catches.length) return null;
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
function DeadlineCard() {
  const { mission: m, state } = useStore();
  // With real agents and no plan, the project is a conversation: say whether an answer is on its way.
  const talk = talking(m, state.scripted);
  if (talk) return (
    <section className="flex items-center gap-2 text-xs">
      <span className={`h-2 w-2 shrink-0 rounded-full ${talk === "answering" ? "bg-accent" : "bg-fg-3"}`} />
      <span className="text-fg">{talkingWord(talk, state.runsTeam)}</span>
    </section>
  );
  if (!state.scripted && m.proposal) {
    const status = m.paused ? "Paused" : m.phase === "plan-review" ? "Waiting for your approval" : m.phase === "done" ? "Shipped" : undefined;
    const runtime = m.estimate?.minutes ? m.estimate.span : undefined;
    if (!status && !m.meta.deadline && !runtime) return null;
    return (
      <section className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {status && <span>{status}</span>}
        {m.meta.deadline && <span className="text-fg-2">Due {m.meta.deadline}</span>}
        {runtime && <span className="text-fg-2">Estimated runtime · {runtime}</span>}
      </section>
    );
  }
  // Nothing is agreed yet, so there is no date to show: only where things stand.
  if (!m.meta.deadline) return (
    <section className="flex items-center gap-2 text-xs">
      <span className={`h-2 w-2 shrink-0 rounded-full ${m.phase === "drafting" ? "bg-accent" : "bg-warn"}`} />
      <span className="text-fg">{m.phase === "drafting" ? "Sizing your request" : "Waiting for your request"}</span>
      {m.phase === "ready" && <span className="text-fg-2">· nothing planned yet</span>}
    </section>
  );
  const today = day("Nov 27");
  const due = day(m.meta.deadline);
  const projected = m.meta.projected === "—" ? due : day(m.meta.projected);
    const late = projected > due;
  const buffer = Math.round((due - projected) / DAY);
  const left = Math.round((due - today) / DAY);
  const tone = m.paused ? "fg-3" : late || m.phase === "plan-review" ? "warn" : "ok";
  const label = m.paused ? "Paused" : m.phase === "drafting" ? "Sizing your request" : m.phase === "plan-review" ? "Waiting for your approval" : m.phase === "done" ? "Shipped" : late ? "At risk" : "On track";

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
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-${tone === "fg-3" ? "fg-3" : tone}`} />
        <span className="text-fg">{label}</span>
        {m.phase === "active" ? <span className="text-fg-2">· {outcome}</span> : <span className="ml-auto whitespace-nowrap text-[11.5px] tabular-nums text-fg-2">Due {m.meta.deadline}</span>}
      </div>
      {m.phase === "active" && (
        <>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className={`h-full rounded-full ${late ? "bg-warn" : "bg-ok"}`} style={{ width: `${m.meta.progress * 100}%` }} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {fact("Progress", `${Math.round(m.meta.progress * 100)}%`)}
            {fact("Finishes", m.meta.projected, late ? "text-warn" : undefined)}
            {fact("Due", `${m.meta.deadline} · ${left}d`)}
          </div>
        </>
      )}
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
  const { mission: m, dispatch, state: { scripted } } = useStore();
  const items: { key: string; kind: NeedKind; title: string; age?: string; holds?: string; go: () => void }[] = [];
  for (const event of m.events) {
    const request = event.approval;
    if (request?.state !== "waiting") continue;
    const action = request.tool === "Run mcp_shiproom_report_review" ? "Review submission" : request.questions ? "Provider question" : "Permission request";
    items.push({ key: event.id, kind: "provider", title: `${event.from} · ${action}`, go: () => scrollTo(`need-${event.id}`) });
  }
  m.impacts.filter((x) => x.status === "pending" || x.status === "assessing").forEach((x) =>
    items.push({ key: x.id, kind: "impact", title: x.request, age: x.status === "assessing" ? "measuring…" : x.metrics[0]?.value, holds: x.status === "assessing" ? undefined : `${x.metrics[1]?.value ?? ""}`, go: () => scrollTo(`need-${x.id}`) }));
  if (m.phase === "plan-review") items.push({ key: "plan", kind: "approve", title: `Approve the ${m.proposal ?? "plan"}`, holds: "all work", go: () => dispatch({ type: "view", view: "plan" }) });
  m.decisions.filter((d) => !m.answers[d.id]).forEach((d) =>
    items.push({ key: d.id, kind: "decision", title: d.title, age: d.waiting, holds: /nothing/i.test(d.blocks) ? undefined : d.blocks.match(/\(([^)]+)\)/)?.[1] ?? "work", go: () => scrollTo(`need-${d.id}`) }));

  return (
    <section>
      <Heading count={items.length} tone={items.length ? "warn" : undefined}>Needs you</Heading>
      {items.length === 0 ? (
        <div className="flex items-center gap-2 text-xs text-fg-2">
          {/* A new project has no decision open, but it is waiting for the owner all the same: say for what. */}
          {m.phase === "ready" && scripted
            ? <><span className="h-1.5 w-1.5 rounded-full bg-warn" /> Your first request, in the box below the conversation</>
            : <><span className="h-1.5 w-1.5 rounded-full bg-ok" /> Nothing waiting on you</>}
        </div>
      ) : (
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
      )}
    </section>
  );
}

/* ---------- 3. Team pulse: the role icon, a state word with a small mark, and a line on the work ---------- */
const statusWord: Record<string, { label: string; cls: string }> = {
  working: { label: "Building", cls: "text-ok" },
  reviewing: { label: "Reviewing", cls: "text-accent" },
  waiting: { label: "Waiting", cls: "text-warn" },
  blocked: { label: "Blocked", cls: "text-risk" },
  idle: { label: "Idle", cls: "text-fg-3" },
  stopped: { label: "Paused", cls: "text-fg-3" },
};

function TeamPulse() {
  const { mission: m, dispatch } = useStore();
  const order = { working: 0, reviewing: 1, waiting: 2, blocked: 2, stopped: 3, idle: 4 } as Record<string, number>;
  const agents = m.team.filter((r) => r.kind !== "orchestrator").sort((a, b) => order[a.status] - order[b.status]);
  return (
    <section>
      <div className="flex items-center"><Heading>Team</Heading>
        <button className="mb-2.5 ml-auto text-2xs text-fg-3 hover:text-fg" onClick={() => dispatch({ type: "view", view: "agents" })}>Open terminals →</button>
      </div>
      <div className="flex flex-col">
        {agents.map((r) => {
          const awaitingAnswer = m.events.some(e => e.approval?.role === r.id && e.approval.state === "waiting");
          const status = m.paused ? "stopped" : awaitingAnswer ? "waiting" : r.status;
          const w = statusWord[status];
          return (
            <button key={r.id} onClick={() => dispatch({ type: "focus", kind: "agent", value: r.id, view: "agents" })}
              className={`agent-row agent-state-${status} -mx-2 mb-1 flex items-center gap-3 rounded-lg px-2 py-1.5 text-left`}>
              <span className="grid h-7 w-7 shrink-0 place-items-center"><RoleAvatar role={{ id: r.templateId ?? r.id, kind: r.kind }} bare /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="pulse-member min-w-0 text-[13px] leading-[18px] font-medium text-fg"><MemberLabel title={r.title} role={r} /></span>
                  <span className={`ml-auto inline-flex shrink-0 items-center gap-1 text-2xs ${w.cls}`}><StateMark status={status} />{w.label}</span>
                </span>
                <span className="mt-1 block truncate text-xs text-fg-2" title={awaitingAnswer ? "Awaiting your answer" : r.status === "idle" ? r.trigger : r.task}>{awaitingAnswer ? "Awaiting your answer" : r.status === "idle" ? r.trigger : r.task}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- 4. Blockers: only when there are any ---------- */
function Blockers() {
  const { mission: m, dispatch } = useStore();
  const blocked = m.milestones.flatMap((x) => x.tasks).filter((t) => t.state === "blocked");
  const loops = m.meta.id === "lumen" ? 1 : 0;
  if (!blocked.length && !loops) return null;
  return (
    <section>
      <Heading>Problems</Heading>
      <div className="flex flex-col gap-1.5">
        {blocked.length > 0 && (
          <button onClick={() => dispatch({ type: "focus", kind: "task", value: blocked[0].id, view: "plan" })} className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2">
            <OctagonAlert size={13} className="shrink-0 text-warn" />
            <span className="flex-1 text-xs text-fg">{blocked.length} task{blocked.length > 1 ? "s" : ""} blocked</span>
            <span className="flex gap-1">{blocked.map((t) => <span key={t.id} className="font-mono text-2xs text-fg-3">{t.id}</span>)}</span>
          </button>
        )}
        {loops > 0 && (
          <div className="flex items-center gap-2.5 py-1.5 text-xs">
            <Repeat size={13} className="shrink-0 text-fg-3" />
            <span className="flex-1 text-fg-2">Loop stopped by Architect</span>
            <span className="text-2xs text-fg-3">fixed</span>
          </div>
        )}
      </div>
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

function MilestoneBar() {
  const { mission: m, dispatch } = useStore();
  const ms = m.milestones.find((x) => x.state === "active") ?? m.milestones[0];
  if (!ms) return null;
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
