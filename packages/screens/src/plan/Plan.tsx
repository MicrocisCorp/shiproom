import { currentFeatureCheck, requirementCheck, specificationRevision, type PlanRevision } from "@shiproom/protocol";
import { useEffect, useState } from "react";
import { ArrowRight, Check, ChevronDown, History, Info, FileText, Workflow, ListChecks, Plus, Trash2 } from "lucide-react";
import type { Milestone, PlanTask } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { ApprovedRequirements, SpecificationWorkspace, StartPlan } from "./Specification";
import { DecisionCard } from "../decisions/DecisionCard";
import { blockedTaskNote, ResumeTaskButton } from "../parts/BlockedTask";
import { markLinked } from "../shell/links";

const stateLabel: Record<PlanTask["state"], { cls: string; label: string }> = {
  done: { cls: "green", label: "Done" },
  active: { cls: "accent", label: "In progress" },
  review: { cls: "accent", label: "In review" },
  todo: { cls: "", label: "Not started" },
  blocked: { cls: "amber", label: "Blocked" },
  dropped: { cls: "", label: "Dropped" },
};

// Dates are shown as "Dec 18" and edited as 2026-12-18. The sample projects live on a day of their own (see the
// Briefing); a real project on today.
const SAMPLE_DAY = new Date("Nov 27 2026 12:00").getTime();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** The date a shown "Dec 18" means: the next one on or after `today`. */
const isoOf = (shown: string, today: number) => {
  if (/\b\d{4}\b/.test(shown)) {
    const date = new Date(shown);
    return Number.isNaN(date.getTime()) ? "" : iso(date);
  }
  const year = new Date(today).getFullYear();
  for (const y of [year, year + 1]) { const d = new Date(`${shown} ${y} 12:00`); if (!Number.isNaN(d.getTime()) && d.getTime() >= today - 86_400_000) return iso(d); }
  return "";
};

const sections = [
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "specs", label: "Specs", icon: FileText },
  { id: "plan", label: "Technical plan", icon: Workflow },
] as const;
type Section = typeof sections[number]["id"];

export function Plan() {
  const { state, mission: m, dispatch } = useStore();
  const [selection, select] = useState<{ section?: Section; focusAt?: number }>({});
  const [specsVisited, setSpecsVisited] = useState(false);
  const focus = state.focus;
  const linkedPlan = (focus?.kind === "task" || focus?.kind === "milestone") && focus.at !== selection.focusAt;
  const pendingDecision = m.decisions.find(d => !m.answers[d.id]);
  const needsClarification = !!pendingDecision && ["plan-review", "drafting", "ready"].includes(m.phase);
  const ticket = m.proposal === "ticket";
  const requirements = m.requirements ?? [];
  const tasks = m.milestones.flatMap(ms => ms.tasks);
  const showEvidence = m.phase === "done" && requirements.length > 0;
  const verified = requirements.filter(r => currentFeatureCheck(m, r)?.status === "verified").length;
  const planning = needsClarification || m.phase === "plan-review" || tasks.length === 0;
  const defaultSection = planning ? "plan" : showEvidence ? "specs" : "tasks";
  const section = linkedPlan ? "tasks" : selection.section ?? defaultSection;
  const displayed = ticket && section === "plan" ? "tasks" : section;
  const hasSpec = !!m.specification?.length || requirements.length > 0;
  const tabs = sections.filter(tab => !ticket || tab.id === "tasks" || (tab.id === "specs" && (hasSpec || section === "specs")));
  const canPlan = (m.phase === "ready" || m.phase === "plan-review") && !needsClarification;
  const choose = (next: Section) => {
    if (next === "specs") setSpecsVisited(true);
    select({ section: next, focusAt: focus?.at });
  };

  return <>
    <div className="page plan-navigation">
      {m.meta.goal && <header className="mb-3">
        <h2 className="selectable">{m.meta.goal}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-fg-2">
          {m.requestId && <button className="underline" onClick={() => dispatch({ type: "focus", kind: "briefing-entry", value: "request-" + m.requestId, view: "briefing" })}>Original request</button>}
          {ticket && !hasSpec && section !== "specs" && state.runsTeam && !state.scripted &&
            <button className="underline" onClick={() => choose("specs")}>Project specs</button>}
          {tasks.length > 1 && <button onClick={() => choose("tasks")} className="underline">{tasks.filter(t => t.state === "done").length} of {tasks.length} tasks complete</button>}
          {!!requirements.length && <button onClick={() => choose("specs")} className="underline">{verified} of {requirements.length} requirements verified</button>}
        </div>
      </header>}
      {pendingDecision && !needsClarification && <div className="mb-3"><DecisionCard key={pendingDecision.id} d={pendingDecision} /></div>}
      <div className="plan-tabs" role="tablist" aria-label="Plan and Specs">
      {tabs.map(({ id, label, icon: Icon }, index) => <button key={id} type="button" role="tab" id={`tab-${id}`}
        aria-controls={`panel-${id}`} aria-selected={displayed === id} tabIndex={displayed === id ? 0 : -1}
        onClick={() => choose(id)} onKeyDown={e => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const last = tabs.length - 1;
          const target = e.key === "Home" ? 0 : e.key === "End" ? last : (index + (e.key === "ArrowLeft" ? last : 1)) % tabs.length;
          const next = tabs[target].id;
          choose(next); document.getElementById(`tab-${next}`)?.focus();
        }}><Icon aria-hidden="true" size={15} />{id === "specs" && showEvidence ? "Spec and evidence" : id === "tasks" && ticket ? "Task" : label}</button>)}
    </div></div>
    <section id={displayed === "tasks" ? "panel-tasks" : "panel-plan"} role="tabpanel" aria-labelledby={displayed === "tasks" ? "tab-tasks" : "tab-plan"} hidden={section === "specs"}>
      <WorkPlan tasksView={displayed === "tasks"} choose={choose} />
    </section>
    <section id="panel-specs" role="tabpanel" aria-labelledby="tab-specs" hidden={section !== "specs"}>
      {(specsVisited || section === "specs") && <div className="page">
      <ApprovedRequirements mission={m} />
      {state.runsTeam && !state.scripted && <section className="mb-4 grid gap-2"><h3>{m.specification?.length ? "Working copy" : "Project specs"}</h3>
        <SpecificationWorkspace key={m.meta.id} project={m.meta.id} initial={m.specification?.[0]?.path} frozen={m.specification}
          generated={m.milestones.length ? {
            "plan.md": [`# Implementation plan · ${m.meta.goal}`, ...m.milestones.map(ms => `## ${ms.title}\n\n${ms.tasks.map(t => t.detail || t.title).join("\n\n")}`)].join("\n\n"),
            "tasks.md": [`# Tasks · ${m.meta.goal}`, ...m.milestones.map(ms => `## ${ms.title}\n\n${ms.tasks.map(t => `- [${t.state === "done" ? "x" : " "}] ${t.id} ${t.title}`).join("\n")}`)].join("\n\n"),
          } : undefined}
          onPlan={canPlan ? docs => { dispatch({ type: "plan-from-spec", path: docs[0].path, revision: specificationRevision(docs) }); dispatch({ type: "view", view: "briefing" }); } : undefined} />
      </section>}
      {state.scripted && !m.specification?.length && !m.requirements?.length && <p className="faint">This sample project has no specs.</p>}
      </div>}
    </section>
  </>;
}

function WorkPlan({ tasksView, choose }: { tasksView: boolean; choose(section: Section): void }) {
  const { state, mission: m, dispatch, toast } = useStore();
  // Arriving from a link (task id or milestone in any message): scroll to it and flash it.
  useEffect(() => {
    const f = state.focus;
    if (!f || Date.now() - f.at > 2000 || (f.kind !== "task" && f.kind !== "milestone")) return;
    const el = document.getElementById(`${f.kind}-${f.value}`);
    if (!el) return;
    markLinked(el);
  }, [state.focus]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const latest = m.planLog[0];
  const waitTarget = (t: PlanTask) => t.waitsOn?.decision ?? t.waitsOn?.task;
  const openWait = (t: PlanTask) => {
    if (t.waitsOn?.task) return markLinked(document.getElementById(`task-${t.waitsOn.task}`));
    if (t.waitsOn?.decision) dispatch({ type: "focus", kind: "briefing-entry", value: "need-" + t.waitsOn.decision, view: "briefing" });
  };
  const changedIn = (title: string) => m.planLog.slice(0, 3).find((r) => r.deltas.some((d) => d.text.startsWith(title.split(" ")[0]) || d.text.includes(title)));
  const editing = m.phase === "plan-review";
  const today = state.scripted ? SAMPLE_DAY : new Date().setHours(12, 0, 0, 0);
  const set = (milestones: Milestone[]) => dispatch({ type: "set-milestones", milestones });
  const patchMs = (i: number, p: Partial<Milestone>) => set(m.milestones.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const patchTask = (i: number, k: number, p: Partial<PlanTask>) => patchMs(i, { tasks: m.milestones[i].tasks.map((t, j) => (j === k ? { ...t, ...p } : t)) });

  const clarification = (editing || m.phase === "drafting" || m.phase === "ready") && m.decisions.find(d => !m.answers[d.id]);
  if (tasksView && !m.milestones.length && !editing) return <div className="page"><h2>Tasks</h2>
    <p className="plan-outline">Tasks appear here when the Project Lead proposes a plan.</p>
    <button className="btn" onClick={() => choose("plan")}>Open technical plan</button></div>;
  const single = m.proposal === "ticket";
  if (clarification && (!tasksView || single)) {
    return <div className="page"><h2>Planning decision</h2><DecisionCard key={clarification.id} d={clarification} /></div>;
  }
  if (m.phase === "ready" && state.runsTeam && !state.scripted) return <StartPlan key={m.meta.id} />;
  if (m.phase === "ready") {
    return <div className="empty" style={{ marginTop: 80 }}><b>Nothing planned yet</b><span>Tell the Project Lead what you want in the Briefing. It proposes a ticket, a milestone or a plan, and it appears here for you to change and approve.</span><button className="btn" style={{ marginTop: 8 }} onClick={() => dispatch({ type: "view", view: "briefing" })}>Open the Briefing</button></div>;
  }
  const what = m.proposal ?? "plan";
  if (m.phase === "drafting") {
    return <div className="empty" style={{ marginTop: 80 }}><b>Your request is being sized</b><span>The Project Lead is working out what it takes. The proposal appears here in a moment.</span></div>;
  }

  return (
    <div className="page">
      {(!tasksView || (single && editing)) && <>
      <div className="page-head plan-heading">
        <div className="plan-heading-text">
          {editing && m.meta.goal && <span className="plan-context">Review the {what}</span>}
          {!m.meta.goal && <h2>{editing ? `Review the ${what}` : "Plan"}</h2>}
        </div>
        {editing ? (
          <>
            <label className="flex items-center gap-2 text-xs text-fg-2" title="Set a target date if you have one.">Done by
              <input className="input" type="date" min={iso(new Date(today))} value={m.meta.deadline ? isoOf(m.meta.deadline, today) : ""} onChange={e => {
                  if (!e.target.validity.valid) return;
                  const date = e.target.value ? new Date(e.target.value + "T12:00:00") : null;
                  dispatch({ type: "set-deadline", deadline: date?.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(!state.scripted && { year: "numeric" }) }) ?? "",
                    daysLeft: date ? Math.max(0, Math.round((date.getTime() - today) / 86400000)) : 0 });
                }} />
            </label>
            <button className="btn primary" disabled={m.paused || !!clarification || !!m.pendingProposalDecisions?.length} onClick={() => dispatch({ type: "approve-plan" })}><Check size={13} />{m.pendingProposalDecisions?.length ? "Awaiting revised proposal" : "Approve " + what}</button>
          </>
        ) : null}
      </div>
      {m.brief?.body && m.brief.body.trim() !== m.meta.goal.trim() && m.brief.body.trim().split(/\r?\n\s*\n/).map((paragraph, i) => <p key={i} className="plan-outline selectable">{paragraph}</p>)}
      <aside className="plan-guidance" aria-label={editing ? "Before approval" : "Plan status"}>
        <Info size={15} aria-hidden="true" />
        <div>
          {(editing || m.planNote) && <strong>{editing ? "Before you approve" : m.planNote}</strong>}
          <p>{editing
            ? single ? "Check the task and its acceptance criteria before the engineer starts." : "Edit titles, add or remove tasks and milestones, or set a deadline. After approval, the Architect brings proposed changes to you."
            : "Changes to the approved plan, goal, or deadline need your approval."}</p>
        </div>
      </aside>
      {m.specification?.[0] && <button className="btn sm mb-3" onClick={() => choose("specs")}><FileText size={13} />View linked spec</button>}
      </>}

      <div className="plan-work-heading">
        <h3>{single ? "Task" : tasksView ? "Tasks by milestone" : "Milestones"}</h3>
        {m.estimate?.span && <small>Estimated {m.estimate.minutes ? "agent time" : "duration"} · {m.estimate.span}</small>}
      </div>
      <div className="card plan-sections">
      {m.milestones.map((ms, i) => {
        const done = ms.tasks.filter((t) => t.state === "done").length;
        return (
          <section key={ms.id} id={`milestone-${i + 1}`} className="ms">
            {!single && <div className="ms-head">
              <span className={`avatar sm ${ms.state === "done" ? "implementor" : ms.state === "active" ? "orchestrator" : "you"}`}>{ms.state === "done" ? <Check size={12} /> : i + 1}</span>
              {editing ? (
                <>
                  <input className="inline-input t grow" value={ms.title} onChange={(e) => patchMs(i, { title: e.target.value })} aria-label="Milestone title" />
                  <input className="inline-input faint" style={{ width: 90, fontSize: 12.5 }} value={ms.due} onChange={(e) => patchMs(i, { due: e.target.value })} aria-label="Due" />
                  <button className="btn ghost sm icon-btn danger" aria-label="Remove milestone" onClick={() => set(m.milestones.filter((_, j) => j !== i))}><Trash2 size={12} /></button>
                </>
              ) : (
                <>
                  <span className="t grow">{ms.title}</span>
                  <span className="faint" style={{ fontSize: 12.5 }}>{done}/{ms.tasks.length}{ms.due && ` · due ${ms.due}`}</span>
                  <div className="progress green" style={{ width: 90 }}><i style={{ width: `${(done / Math.max(1, ms.tasks.length)) * 100}%` }} /></div>
                </>
              )}
            </div>}
            {!tasksView && (editing || ms.tasks.length > 0) && <button className="plan-task-link" onClick={() => {
              dispatch({ type: "focus", kind: "milestone", value: String(i + 1), view: "plan" });
            }}>{ms.tasks.length ? `View ${ms.tasks.length} ${ms.tasks.length === 1 ? "task" : "tasks"}` : "Add tasks"}<ArrowRight size={13} /></button>}
            {tasksView && ms.tasks.map((t, k) => {
              const s = stateLabel[t.state];
              const revisionOf = (criterion: string) => m.requirements?.find(r => requirementCheck(r) === criterion)?.revision ?? 1;
              const earlierChecks = t.requirementEvidence?.filter(e => !t.requirements?.includes(e.requirement) || (e.revision ?? 1) !== revisionOf(e.requirement));
              return (
                <div key={t.id + k} id={`task-${t.id}`} className="ms-task">
                  <span className={`check ${t.state}`} style={{ padding: 0 }}><span className="ic">{t.state === "done" && <Check size={9} />}</span></span>
                  <span className="n">{t.id}</span>
                  {editing ? (
                    <input className="inline-input" value={t.title} onChange={(e) => patchTask(i, k, { title: e.target.value })} aria-label="Task" />
                  ) : (
                    <span>{t.title}{(() => { const r = changedIn(`${t.id} ${t.title}`); return r && !editing ? <button className="changed-pill" onClick={() => { setHistoryOpen(true); requestAnimationFrame(() => markLinked(document.getElementById(`rev-${r.id}`))); }}>Changed in v{r.version} · {r.date.replace("Today · ", "today ")}</button> : null; })()}</span>
                  )}
                  <span className="faint" style={{ fontSize: 12.5 }}>{t.owner}</span>
                  {editing ? (
                    <button className="btn ghost sm icon-btn danger" disabled={single} aria-label="Remove task" onClick={() => patchMs(i, { tasks: ms.tasks.filter((_, j) => j !== k) })}><Trash2 size={12} /></button>
                  ) : (() => {
                    // Every status says where to go: the decision or task it waits on, the review, or the agent doing it.
                    const label = t.state === "blocked" ? (t.waitsOn?.task ? `Blocked by ${t.waitsOn.task}` : t.waitsOn?.decision ? "Waiting on you" : s.label) : s.label;
                    const cls = t.state === "blocked" && t.waitsOn?.task ? "" : t.state === "blocked" && t.waitsOn?.decision ? "waiting" : s.cls;
                    const agent = () => { const r = m.team.find((x) => x.title === t.owner); if (r) dispatch({ type: "focus", kind: "agent", value: r.id, view: "agents" }); };
                    const go = t.state === "blocked" ? (waitTarget(t) ? () => openWait(t) : agent)
                      : (t.state === "review" || t.state === "done") && m.changeSets.some(x => x.task.startsWith(t.id + " ")) ? () => { const c = m.changeSets.find((x) => x.task.startsWith(t.id + " ")); if (c) dispatch({ type: "focus", kind: "branch", value: c.branch, view: "changes" }); }
                      : t.state === "active" ? agent
                      : null;
                    const chip = go ? <button className={`chip link ${cls}`} title="Open" onClick={go}>{label} →</button> : <span className={`text-xs ${t.state === "done" ? "text-ok" : "text-fg-3"}`}>{label}</span>;
                    // A task held up by a tool or a member that stopped is picked up again where it stopped.
                    if (t.state !== "blocked" || waitTarget(t) || !state.runsTeam) return chip;
                    return <span className="inline-flex items-center gap-1.5">{chip}<ResumeTaskButton task={t} /></span>;
                  })()}
                  {!editing && t.note && <div className="col-start-3 col-end-[-1]">{waitTarget(t) ? <button className="text-xs text-warn underline decoration-current/30 underline-offset-2 hover:decoration-current" onClick={() => openWait(t)}>{t.note}</button> : <span className="faint" style={{ fontSize: 12.5 }}>{t.state === "blocked" ? blockedTaskNote(t) : t.note}</span>}</div>}
                  {editing && !!m.requirements?.length && <details className="col-start-3 col-end-[-1] text-xs"><summary>Assign requirements</summary>
                    {m.requirements.map(r => {
                      const check = requirementCheck(r), selected = t.requirements ?? [];
                      return <label className="flex items-start gap-2" key={r.id}><input type="checkbox" checked={selected.includes(check)}
                        disabled={!selected.includes(check) && selected.length >= 10}
                        onChange={e => patchTask(i, k, { requirements: e.target.checked ? [...selected, check] : selected.filter(s => s !== check) })} />{r.id} · {r.text}</label>;
                    })}
                  </details>}
                  {editing && !t.requirements?.some(c => m.requirements?.some(r => requirementCheck(r) === c)) && <label className="col-start-3 col-end-[-1] grid gap-1 text-xs text-fg-2">Acceptance criteria (one per line)
                    <textarea className="input" rows={2} key={t.id} defaultValue={t.requirements?.join("\n") ?? ""}
                      onBlur={e => {
                        const criteria = [...new Set(e.currentTarget.value.split("\n").map(s => s.trim()).filter(Boolean))];
                        if (criteria.length > 10 || criteria.some(s => s.length > 400)) {
                          toast("Use up to 10 criteria of 400 characters each.", "warning"); e.currentTarget.value = (t.requirements ?? []).join("\n"); return;
                        }
                        if (criteria.join("\n") !== (t.requirements ?? []).join("\n")) patchTask(i, k, { requirements: criteria });
                      }} />
                  </label>}
                  {(!editing || !!m.requirements?.length) && !!t.requirements?.length && <div className="col-start-3 col-end-[-1] grid gap-1 text-xs">
                    <b>Acceptance criteria</b>
                    {t.requirements.map((r, ix) => {
                      const mapped = m.requirements?.find(req => requirementCheck(req) === r);
                      const reports = t.requirementEvidence?.filter(e => e.requirement === r && (e.revision ?? 1) === (mapped?.revision ?? 1));
                      const source = mapped && <button className="ml-2 text-xs text-accent underline" onClick={() => {
                        choose("specs");
                        requestAnimationFrame(() => {
                          const entry = document.getElementById("requirement-" + mapped.id);
                          if (entry instanceof HTMLDetailsElement) entry.open = true;
                          markLinked(entry);
                        });
                      }}>View requirement</button>;
                      if (!reports?.length) return <p key={ix}>{r}{source}{!editing && <small className="ml-2 text-fg-3">{(mapped?.revision ?? 1) > 1 ? "Revised · needs review" : t.state === "done" || t.state === "dropped" ? "No verification recorded" : "Awaiting evidence"}</small>}</p>;
                      return <details key={ix}><summary><span className={reports.at(-1)?.met ? "text-ok" : "text-risk"} aria-label={reports.at(-1)?.met ? "Met" : "Not met"}>{reports.at(-1)?.met ? "✓" : "✕"}</span> {r}</summary>{source}{reports.map((e, j) =>
                        <p className="my-1 selectable" key={j}><b>{e.met ? "Met" : t.waivedRequirements?.includes(r) && e === reports.at(-1) ? "Waived by owner" : "Not met"}</b> · {e.reviewer} · Round {e.round} · <code>{e.sha.slice(0, 7)}</code><br />{e.why} {e.where}</p>
                      )}</details>;
                    })}
                  </div>}
                  {!!earlierChecks?.length && <details className="col-start-3 col-end-[-1] text-xs"><summary>Earlier requirement checks</summary>
                    {earlierChecks.map((e,i) => <p key={i}>{e.requirement} · {e.met ? "Met" : "Not met"} · {e.reviewer} · <code title={e.sha}>{e.sha.slice(0,7)}</code> {e.why} {e.where}</p>)}
                  </details>}
                  {t.detail !== undefined && (editing ? (
                    <label className="col-start-3 col-end-[-1] grid gap-1 text-xs text-fg-3">
                      Task instructions and checks
                      <textarea className="input" rows={3} maxLength={4000} value={t.detail}
                        onChange={(e) => patchTask(i, k, { detail: e.target.value })} />
                    </label>
                  ) : (
                    <details className="col-start-3 col-end-[-1] text-xs text-fg-3">
                      <summary>Task instructions and checks</summary>
                      <p className="selectable whitespace-pre-wrap">{t.detail}</p>
                    </details>
                  ))}
                </div>
              );
            })}
            {tasksView && editing && !single && (
              <button className="add-task" onClick={() => patchMs(i, { tasks: [...ms.tasks, { id: `${i + 1}.${Math.max(0, ...m.milestones.flatMap(group => group.tasks).filter(task => task.id.startsWith((i + 1) + ".")).map(task => Number(task.id.split(".")[1]) || 0)) + 1}`, title: "New task", owner: "Full-Stack Engineer", state: "todo" }] })}>
                <Plus size={12} /> Add task
              </button>
            )}
          </section>
        );
      })}
      {m.planLog.length > 0 && !editing && (
        <section className="plan-history" id="plan-history">
          <button className="ph-head" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>
            <History size={14} />
            <b className="grow" style={{ textAlign: "left" }}>Plan history · v{latest.version}</b>
            <span className="faint" style={{ fontSize: 12.5 }}>Last change {latest.date}</span>
            <ChevronDown size={14} style={{ transform: historyOpen ? "rotate(180deg)" : undefined }} />
          </button>
          {historyOpen && m.planLog.map((r, i) => <Revision key={r.id} r={r} current={i === 0} />)}
        </section>
      )}
      </div>
      {!tasksView && editing && (
        <button className="add-role" onClick={() => set([...m.milestones, { id: `m${Date.now()}`, title: "New milestone", due: "", state: "todo", tasks: [] }])}>
          <Plus size={14} /> Add milestone
        </button>
      )}
    </div>
  );
}

const deltaLabel = { added: "Added", removed: "Removed", changed: "Changed", unblocked: "Unblocked" } as const;

function Revision({ r, current }: { r: PlanRevision; current: boolean }) {
  const { dispatch } = useStore();
  return (
    <div className="rev" id={`rev-${r.id}`}>
      <div className="row" style={{ gap: 8 }}>
        <span className={`chip ${current ? "accent" : ""}`}>v{r.version}</span>
        <b className="grow">{r.title}</b>
        <span className="faint" style={{ fontSize: 12.5 }}>{r.date}</span>
      </div>
      <div className="faint" style={{ fontSize: 12.5, margin: "3px 0 0 44px" }}>{r.by} · {r.why}</div>
      {r.deltas.length > 0 && (
        <div className="deltas">
          {r.deltas.map((d, i) => (
            <div key={i} className={`delta ${d.kind}`}>
              <span className="dk">{deltaLabel[d.kind]}</span>
              <span className="dt">{d.text}</span>
              {(d.before || d.after) && (
                <span className="dba">
                  {d.before && <span className="db">{d.before}</span>}
                  {d.before && d.after && <ArrowRight size={11} className="faint" />}
                  {d.after && <span className="da">{d.after}</span>}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {r.link && (
        <button className="btn ghost sm" style={{ marginLeft: 38, marginTop: 4 }} onClick={() => { dispatch({ type: "view", view: r.link!.view }); if (r.link!.anchor) setTimeout(() => document.getElementById(r.link!.anchor!)?.scrollIntoView({ behavior: "smooth" }), 80); }}>
          {r.link.label} <ArrowRight size={11} />
        </button>
      )}
    </div>
  );
}
