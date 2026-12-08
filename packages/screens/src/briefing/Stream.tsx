// The Briefing as one conversation: every status note, change, decision, impact check and plan change
// arrives in time order and anything new is appended at the bottom. The view opens at the latest entry.
import type { MissionState } from "@shiproom/protocol";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { StateMark } from "../parts/identity";
import { ArrowDown, ArrowRight, Check, History } from "lucide-react";
import { useStore } from "../state/store";
import { sizeOf } from "@shiproom/protocol";
import { DecisionCard } from "../decisions/DecisionCard";
import { ImpactCard } from "../decisions/ImpactCard";
import { ChangeEntry } from "./WhatChanged";
import { Prose, ProseOpener, Rich } from "@shiproom/catalog";
import { RoleTag } from "../parts/identity";
import { BlockedTask } from "../parts/BlockedTask";
import { markLinked } from "../shell/links";
import { SpecSuggestion } from "./SpecSuggestion";
import { Pulse } from "./Pulse";
import { PaneEdge, usePaneWidth, type PaneSize } from "../shell/panes";

// What the Project Lead may do, said where the conversation has not started yet.
const EMPTY = {
  read: ["can read everything in", " and changes nothing."],
  ask: ["works in", " and asks you before anything outside it or online."],
  auto: ["works in", " and asks you only about what its tool judges risky."],
  full: ["has full access to this computer, starting in", ", and does not ask first."],
} as const;

// The team's rail beside the conversation, as wide as the owner drags it.
const RAIL: PaneSize = { initial: 340, min: 280, max: 560 };
import { AttachmentChip, AttachmentViewer, Composer, type Attachment } from "../parts/Composer";
import { ModelSwitch } from "../parts/ModelSwitch";
import { PermissionSwitch } from "../parts/PermissionSwitch";
import { ApprovalCard } from "./Approval";
import { ReviewRun } from "../changes/ReviewRun";
import { CatchBody, catchLabel } from "../catches/Catches";
import { openerFor } from "../host/open";

// Where a script stands in for the agents, its day is pinned so the sample projects read the same every time.
// With real agents every entry carries when it happened, and today is today.
const SCRIPT_TODAY = new Date("Nov 27 2026 12:00").getTime();
let TODAY = SCRIPT_TODAY;
const noonToday = () => { const d = new Date(); d.setHours(12, 0, 0, 0); return d.getTime(); };
// Minutes since the start of today for a real moment: negative for the days before.
const minutesAt = (at: number) => (at - (TODAY - 12 * 3_600_000)) / 60_000;
function minutes(t: string | undefined, fallback: number): number {
  if (!t) return fallback;
  const hm = (x: string) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; };
  if (/^Yesterday/.test(t)) return -1440 + 12 * 60;
  let m = t.match(/^Today ·? ?(\d{1,2}:\d{2})/);
  if (m) return hm(m[1]);
  m = t.match(/^(\w{3} \d{1,2}) · (\d{1,2}:\d{2})/);
  if (m) return Math.round((new Date(`${m[1]} 2026 12:00`).getTime() - TODAY) / 86400000) * 1440 + hm(m[2]);
  m = t.match(/^(\d{1,2}:\d{2})$/);
  if (m) return hm(m[1]);
  return fallback;
}
const dayLabel = (at: number) => {
  const d = Math.floor(at / 1440);
  if (d === 0) return "Today";
  if (d === -1) return "Yesterday";
  return new Date(TODAY + d * 86400000).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
};
const hhmm = (at: number) => { const m = Math.floor(((at % 1440) + 1440) % 1440); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

interface Entry { key: string; at: number; seq?: number; needsAction?: boolean; timeless?: boolean; who: { title: string; id: string; kind: "orchestrator" | "lead" | "implementor" | "reviewer" } | null; label?: string; body: ReactNode; compact?: boolean }

const PM = { title: "Project Lead", id: "orchestrator", kind: "orchestrator" as const };
function who(m: MissionState, title: string) {
  const r = m.team.find((x) => x.title.toLowerCase() === title.toLowerCase());
  return r ? { title: r.title, id: r.templateId ?? r.id, kind: r.kind } : { ...PM, title };
}

function buildEntries(m: MissionState, scripted: boolean, go: (v: "plan" | "changes" | "catches") => void, dispatchApprove: () => void): Entry[] {
  TODAY = scripted ? SCRIPT_TODAY : noonToday();

  const out: Entry[] = [];
  let seq = 0;
  const add = (e: Omit<Entry, "key"> & { key?: string }) => out.push({ key: e.key ?? `e${seq++}`, ...e });

  for (const s of m.specSuggestions ?? []) add({ key: s.id, who: PM, at: minutesAt(s.at), body: <SpecSuggestion key={s.id} suggestion={s} /> });

  // With real agents, the plan's approval and its changes are said in the conversation as they happen.
  if (scripted) m.planLog.forEach((r) => add({ seq: r.seq,
    key: r.id, at: minutes(r.date, -9000), who: who(m, "Architect"), 
    body: (
      <button onClick={() => go("plan")} className="-mx-3 block w-[calc(100%+24px)] rounded-lg px-3 py-2 text-left hover:bg-surface-2">
        <div className="flex items-center gap-2 text-sm text-fg"><History size={14} className="text-accent" />Plan v{r.version}: {r.title}<ArrowRight size={13} className="ml-auto text-fg-3" /></div>
        <div className="mt-0.5 text-xs text-fg-3">{r.by} · {r.why}</div>
        {r.deltas.length > 0 && (
          <div className="mt-1.5 flex flex-col gap-0.5">
            {r.deltas.map((d, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className={`w-[64px] text-xs ${d.kind === "added" ? "text-ok" : d.kind === "removed" ? "text-risk" : d.kind === "unblocked" ? "text-accent" : "text-warn"}`}>{d.kind[0].toUpperCase() + d.kind.slice(1)}</span>
                <span className={`${d.kind === "removed" ? "text-fg-3 line-through" : "text-fg"}`}>{d.text}</span>
                {d.before && <span className="text-fg-3 line-through">{d.before}</span>}
                {d.before && d.after && <ArrowRight size={11} className="text-fg-3" />}
                {d.after && <span className="text-fg-2">{d.after}</span>}
              </div>
            ))}
          </div>
        )}
      </button>
    ),
  }));

  m.changes.forEach((c) => add({ key: c.id, at: minutes(c.time, 0), who: who(m, c.agent), body: <ChangeEntry c={c} /> }));

  // Live reviews of each change, updated in place as reviewers work through their checklists. A real change
  // carries when it was handed over; the sample ones are pinned to their place in the sample day.
  const reviewAt: Record<string, string> = { c1: "13:50", c2: "14:05", c3: "14:34" };
  const when = (at: number | undefined, shown: string | undefined, fallback = 0) => (at === undefined ? minutes(shown, fallback) : minutesAt(at));
  m.changeSets.forEach((c) => {
    const rv = m.reviews[c.id];
    if (!rv?.reviewers.length) return;
    add({
      needsAction: rv.stage === "owner", key: `rv-${c.id}`, at: when(c.at, reviewAt[c.id]) + 0.2, who: PM,
      body: (
        <div>
          <p className="mb-2 text-sm leading-5 text-fg">
            {rv.stage === "reviewing" ? "Reviewing " : "Review of "}<Rich text={c.task.split(" ")[0]} /> {c.task.replace(/^\S+\s/, "")}
          </p>
          <ReviewRun csId={c.id} compact />
        </div>
      ),
    });
  });

  // What one agent caught in another's work, said by the one who caught it, with what it would have cost later.
  (m.catches ?? []).forEach((c) => add({
    seq: c.seq, key: c.id, at: when(c.at, c.time) + 0.3, who: who(m, c.by[0]), label: catchLabel(c),
    body: (
      <div>
        <CatchBody c={c} />
        <button onClick={() => go("catches")} className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline">All catches <ArrowRight size={12} /></button>
      </div>
    ),
  }));

  m.decisions.forEach((d) => add({ seq: d.seq, needsAction: !m.answers[d.id], key: d.id, at: when(d.at, d.time), who: who(m, d.raisedBy === "You" ? "Project Lead" : d.raisedBy), label: m.answers[d.id] ? "Decision" : "Needs your decision", body: <div id={`need-${d.id}`}><DecisionCard d={d} /></div> }));

  m.impacts.forEach((x) => add({ seq: x.seq, needsAction: x.status === "pending", key: x.id, at: minutes(x.time, 0) + 0.5, who: who(m, "Architect"), body: <div id={`need-${x.id}`}><ImpactCard im={x} /></div> }));

  const currentStop = m.paused ? m.events.slice().reverse().find(e => e.kind === "team-stop") : undefined;
  m.events.forEach((e) => {
    const at = e.at === undefined ? minutes(e.time, 0) : minutesAt(e.at);
    const seq = e.seq;
    if (e.blockedTask && !m.events.slice(m.events.indexOf(e) + 1).some(next => next.blockedTask === e.blockedTask)) {
      const task = m.milestones.flatMap(ms => ms.tasks).find(t => t.id === e.blockedTask && t.state === "blocked" && !t.waitsOn && t.note === e.body);
      if (task) {
        add({ key: e.id, at, seq, who: who(m, e.from), body: <BlockedTask task={task} /> });
        return;
      }
    }
    if (e.kind === "team-stop") add({ key: e.id, at, seq, who: null, body: (
      <p role="status" className="text-xs text-fg-2">{e.body}{e === currentStop && (m.hasRunningAgents ? " Stopping agents…" : " All project agents are stopped.")}</p>
    ) });
    else if (e.kind === "you") add({ key: e.id, at, seq, who: null, body: (
      <div id={`request-${e.id}`} className="briefing-user-message ml-auto flex max-w-[75%] min-w-0 flex-col gap-1.5">
        {e.attachments && <div className="flex flex-wrap items-end justify-end gap-1.5">{e.attachments.map((x) => <SentAttachment key={x.id} a={x} />)}</div>}
        {e.body && <div className="text-sm leading-5 text-fg">{e.body}</div>}
        {m.requestId === e.id && <button className="self-start text-xs text-accent underline" onClick={() => go("plan")}>View work</button>}
      </div>
    ) });
    else if (e.kind === "approval" && e.approval) add({
      needsAction: e.approval.state === "waiting", key: e.id, at, seq, who: who(m, e.from), label: e.approval.tool === "Run mcp_shiproom_report_review" ? "Review report" : e.approval.questions ? "Provider question" : e.approval.state === "waiting" ? "Needs your approval" : "Approval",
      body: <div id={`need-${e.id}`}><ApprovalCard a={e.approval} /></div>,
    });
    else if (e.kind === "progress-review") add({ key: e.id, at, seq, who: who(m, e.from), label: e.title, body: <Prose text={e.body} /> });
    else if (e.kind === "update") add({ key: e.id, at, seq, who: who(m, e.from), compact: true, body: <Rich text={e.body} /> });
    else if (e.kind === "guard" || e.kind === "milestone") add({
      key: e.id, at, who: who(m, e.from), body: (
        <div>
          <div className="text-sm text-fg">{e.title}</div>
          <div className="mt-0.5 text-sm leading-5 text-fg-2"><Rich text={e.body} /></div>
        </div>
      ),
    });
    // What a model wrote is drawn as it wrote it; the script's lines use Shiproom's own marks and links.
    else add({ key: e.id, at, seq, who: who(m, e.from), body: scripted ? <p className="text-sm leading-5 text-fg"><Rich text={e.body} /></p> : <Prose text={e.body} /> });
  });

  // A real agent at work, before it has written anything: what it is doing, in its own words.
  // While it writes, the answer itself is what shows.
  const busy = scripted ? undefined : m.team.find((r) => r.status === "working" && r.task !== "Writing");
  if (busy) add({
    key: "working", at: Math.max(0, ...out.map((e) => e.at)) + 0.01, who: who(m, busy.title), compact: true, timeless: true,
    body: <span className="inline-flex items-center gap-1.5 text-[13px] leading-[20px] text-fg-2" role="status"><StateMark status="working" /> {busy.task}</span>,
  });

  if (m.brief) add({
    key: "brief", at: minutes(m.brief.time, 0) + 0.9, who: PM,
    body: (
      <div>
        <p className="text-sm leading-5 text-fg"><Rich text={m.brief.body} /></p>
        <ul className="mt-2 flex list-none flex-col gap-1">
          {m.brief.bullets.map((b) => <li key={b} className="relative pl-3.5 text-sm leading-5 text-fg-2 before:absolute before:left-0 before:top-[8px] before:h-1 before:w-1 before:rounded-full before:bg-fg-3"><Rich text={b} /></li>)}
        </ul>
      </div>
    ),
  });

  // The work the owner asked for is being worked out, then proposed. Both sit at the end of the stream.
  const latest = Math.max(0, ...m.events.map((e) => minutes(e.time, 0)));
  if (m.phase === "drafting") add({
    key: "drafting", at: latest + 0.1, seq: Infinity, who: PM,
    body: (
      <div>
        <div className="text-[15px] text-fg">Working out what this takes</div>
        <p className="mt-1 text-sm text-fg-2">Reading {m.meta.repo} and sizing your request with the {m.team.find((r) => r.kind === "lead")?.title ?? "team"}. You approve it before anyone writes code.</p>
        <div className="drafting">
          {[m.fresh ? "Reading the project" : "Reading the code and its history", "Deciding whether this is a ticket, a milestone or a plan", "Splitting it into tasks and estimating each one", "Assigning reviewers to each task"].map((s, i) => (
            <div key={s} className="draft-step" style={{ animationDelay: `${i * 0.7}s` }}><StateMark status="working" /> {s}</div>
          ))}
        </div>
      </div>
    ),
  });
  if (m.phase === "plan-review" && !m.pendingProposalDecisions?.length) {
    const shape = m.proposal ?? "plan";
    const tasks = m.milestones.flatMap((x) => x.tasks);
    const reviewers = m.team.filter((r) => r.kind === "reviewer" || r.kind === "lead").map((r) => r.title);
    add({
      needsAction: true, key: "plan-review", at: latest + 0.1, seq: Infinity, who: PM, label: "Needs your approval",
      body: (
        <div id="need-plan" className="decision urgent">
          <h3 style={{ marginTop: 0 }}>{shape === "plan" ? "Your plan is ready to review" : `Proposed ${shape}: ${m.milestones[0]?.title ?? ""}`}</h3>
          <p className="ctx">
            {sizeOf(m)}{m.estimate?.minutes ? ` · Estimated agent runtime after approval: ${m.estimate.span}.` : ` · ${m.estimate?.span ?? "Planned work"}.`}{m.meta.deadline && <> Due {m.meta.deadline}.</>}
            {reviewers.length > 0 && <> Every task is reviewed by the {reviewers.length < 2 ? reviewers[0] : `${reviewers.slice(0, -1).join(", ")} and ${reviewers[reviewers.length - 1]}`}.</>}
          </p>
          {shape !== "plan" && (
            <ul className="mb-3 mt-1 flex list-none flex-col gap-0.5">
              {tasks.slice(0, 6).map((t) => <li key={t.id} className="flex gap-2 text-[13px] leading-[20px]"><span className="w-6 shrink-0 tabular-nums text-fg-3">{t.id}</span><span className="min-w-0 flex-1 text-fg">{t.title}{t.detail && <span className="block whitespace-pre-wrap text-xs text-fg-2">{t.detail}</span>}</span><span className="shrink-0 text-fg-3">{t.owner}</span></li>)}
              {tasks.length > 6 && <li className="pl-8 text-xs text-fg-3">and {tasks.length - 6} more</li>}
            </ul>
          )}
          <div className="decision-foot">
            <button className="btn primary" disabled={m.paused || m.decisions.some(d => !m.answers[d.id])} onClick={dispatchApprove}><Check size={13} /> Approve {shape === "plan" ? "the plan" : `this ${shape}`}</button>
            <button className="btn" onClick={() => go("plan")}>Change it <ArrowRight size={13} /></button>
          </div>
        </div>
      ),
    });
  }

  return out.map((e, i) => ({ e, i })).sort((a, b) => (a.e.seq && b.e.seq ? a.e.seq - b.e.seq : a.e.at - b.e.at || a.i - b.i)).map((x) => x.e);
}

export function Briefing({ showRail }: { showRail: boolean }) {
  const { mission: m, dispatch, toast } = useStore();
  const { state } = useStore();
  const [railWidth, setRailWidth] = usePaneWidth("rail", RAIL);
  const [draft, setDraft] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!state.compose || Date.now() - state.compose.at > 2000) return;
    setDraft(state.compose.text);
    setTimeout(() => { composer.current?.focus(); composer.current?.setSelectionRange(9999, 9999); }, 50);
  }, [state.compose]);
  const sectionRef = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [unread, setUnread] = useState(0);
  const go = (v: "plan" | "changes" | "catches") => dispatch({ type: "view", view: v });
  const entries = buildEntries(m, state.scripted, go, () => dispatch({ type: "approve-plan" }));
  const count = entries.length;
  const prev = useRef(count);
  const atBottom = () => { const el = scroller.current; return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120; };
  const toBottom = (smooth = true) => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: smooth ? "smooth" : "auto" });

  // Open at the latest entry; follow new ones if you're already at the bottom, otherwise count them.
  useLayoutEffect(() => { toBottom(false); }, [m.meta.id]);
  // A project with nothing agreed yet opens ready to type: the conversation is where the work starts.
  useEffect(() => { if (m.phase === "ready") composer.current?.focus(); }, [m.meta.id, m.phase]);
  useEffect(() => {
    if (count > prev.current) { if (atBottom()) { toBottom(); setUnread(0); } else setUnread((u) => u + count - prev.current); }
    prev.current = count;
  }, [count]);
  // An answer being written grows in place: stay with it, unless the owner has scrolled up to read.
  const writing = m.events.length ? m.events[m.events.length - 1].body.length : 0;
  useEffect(() => { if (atBottom()) toBottom(false); }, [writing]);
  useEffect(() => {
    if (state.focus?.kind === "briefing-entry") markLinked(document.getElementById(state.focus.value));
  }, [state.focus]);
  const working = !m.paused && (state.scripted ? m.team.some(r => r.status === "working" || r.status === "reviewing") : m.hasRunningAgents);

  const send = (typed: string, files: Attachment[]) => {
    const text = typed || (files.length ? "" : "");
    if (!text && !files.length) return;
    // The Project Lead decides what this is: a first request, a change to the plan, or a question.
    dispatch({ type: "say", text, attachments: files.length ? files : undefined });
    setDraft("");
    setTimeout(() => toBottom(), 30);
  };

  // What an agent names in its answer (a file, a page) opens in the owner's own app for it.
  const opener = useMemo(() => (state.scripted ? null : openerFor(m.meta.repo)), [state.scripted, m.meta.repo]);

  let lastDay: string | null = null;
  return (
    <div className={showRail ? "briefing" : "briefing alone"} style={{ "--rail-w": `${railWidth}px` } as CSSProperties}>
      <section className="feed-col relative" ref={sectionRef}>
        <div className="feed" ref={scroller} onScroll={() => { if (atBottom()) setUnread(0); }}>
          <ProseOpener value={opener}>
          <div className="feed-inner !gap-0">
            {entries.map((e) => {
              const d = dayLabel(e.at);
              const showDay = d !== lastDay;
              lastDay = d;
              return (
                <div key={e.key}>
                  {showDay && <div data-today={d === "Today" || undefined} className="briefing-day my-3 text-center text-xs text-fg-3">{d}</div>}
                  {e.who === null ? (
                    <div className="my-2 flex">{e.body}</div>
                  ) : e.compact ? (
                    <div className="briefing-update">
                      <div className="briefing-byline">
                        <RoleTag byline id={e.who.id} title={e.who.title} />
                        {!e.timeless && <span className="text-2xs tabular-nums text-fg-3">{hhmm(e.at)}</span>}
                      </div>
                      <div className="briefing-update-body">{e.body}</div>
                    </div>
                  ) : (
                    <div className={`briefing-entry ${e.needsAction ? "needs-action" : ""}`}>
                      <div className="briefing-byline">
                        <RoleTag byline id={e.who.id} title={e.who.title} />
                        {e.label && <span className={`text-xs ${/Needs/.test(e.label) ? "text-warn" : "text-fg-3"}`}>{e.label}</span>}
                        <span className="text-2xs tabular-nums text-fg-3">{hhmm(e.at)}</span>
                      </div>
                      <div className="min-w-0">{e.body}</div>
                    </div>
                  )}
                </div>
              );
            })}
            {!entries.length && (
              <p className="m-auto max-w-[420px] py-16 text-center text-sm leading-[21px] text-fg-3">
                The Project Lead {EMPTY[m.permission ?? "ask"][0]} <span className="text-fg-2">{m.meta.name}</span>{EMPTY[m.permission ?? "ask"][1]}
              </p>
            )}
            <div className="h-6" />
          </div>
          </ProseOpener>
        </div>

        {unread > 0 && (
          <button onClick={() => { toBottom(); setUnread(0); }}
            className="absolute bottom-[104px] left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs text-white shadow-lg">
            <ArrowDown size={13} /> {unread} new
          </button>
        )}

        <Composer key={m.meta.id} liveProject={state.scripted ? undefined : m.meta.id} draft={draft} setDraft={setDraft} composerRef={composer} dropRoot={sectionRef} onToast={toast}
          placeholder={!state.scripted ? `Ask about ${m.meta.name}` : m.phase === "ready" ? `Describe what you want to ${m.fresh ? "build" : "add or change"}` : undefined}
          permissionSlot={<PermissionSwitch />}
          modelSlot={(() => { const pm = m.team.find((r) => r.kind === "orchestrator"); return pm ? <ModelSwitch role={pm} compact composer /> : null; })()}
          // The sample projects come with a few file names to point at; a real project lists what its changes touched.
          projectFiles={Array.from(new Set(m.changeSets.flatMap((c) => c.files.map((f) => f.path)).concat(state.scripted ? ["src/screens/Home.tsx", "src/player/LessonText.tsx", "app.json", "README.md"] : [])))}
          onStop={working ? () => { dispatch({ type: "pause-team", paused: true }); requestAnimationFrame(() => toBottom(false)); } : undefined}
          onSend={send} />
      </section>
      {/* The rail is the team's standing: what needs the owner, what was caught, the milestone. One agent has none. */}
      {showRail && <>
        <PaneEdge side="right" width={railWidth} size={RAIL} onWidth={setRailWidth} label="Team rail width" style={{ right: `calc(${railWidth}px - 4px)` }} />
        <Pulse />
      </>}
    </div>
  );
}

function SentAttachment({ a }: { a: Attachment }) {
  const [open, setOpen] = useState(false);
  return <>{a.type.startsWith("image/") && a.url
    ? <button onClick={() => setOpen(true)} title={a.name}><img src={a.url} alt={a.name} className="max-h-40 max-w-[260px] rounded-xl border border-line object-cover" /></button>
    : <AttachmentChip a={a} onOpen={() => setOpen(true)} />}{open && <AttachmentViewer a={a} onClose={() => setOpen(false)} />}</>;
}
