// Everything one agent caught in another's work: the totals, each agent's part of them, and the list.
// The Briefing shows each catch as it happens; this is where the owner comes to see them all.
import type { MissionState } from "@shiproom/protocol";
import { Prose, ProseOpener, type Opener } from "@shiproom/catalog";
import { openerFor } from "../host/open";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { tally, type Catch } from "@shiproom/domain";
import { fmtHours, fmtUsd, names, stageWords } from "./words";
import { useStore } from "../state/store";
import { RoleAvatar, RoleTag } from "../parts/identity";

const roleOf = (m: MissionState, title: string) => {
  const r = m.team.find((x) => x.title === title);
  return r ? { id: r.templateId ?? r.id, kind: r.kind } : { id: "custom", kind: "reviewer" as const };
};

// One catch, worded the same in the Briefing and in the list: what it was, whose work it was in, what happened
// to it, and what finding it later would have cost.
export function CatchBody({ c }: { c: Catch }) {
  const { mission, dispatch, state } = useStore();
  const task = c.task && mission.milestones.flatMap(ms => ms.tasks).find(t => t.id === c.task);
  const stage = stageWords[c.stage];
  const change = mission.changeSets.find(cs => cs.id === c.csId);
  const openFile = state.scripted ? null : openerFor(mission.meta.repo);
  const openCitation: Opener = async target => {
    const path = target.replace(/:\d+(?::\d+|[–-]\d+)?$/, "");
    const matches = change?.files.filter(f => f.path === path || f.path.endsWith("/" + path)) ?? [];
    const file = matches.find(f => f.path === path) ?? (matches.length === 1 ? matches[0] : undefined);
    if (file) {
      dispatch({ type: "focus", kind: "file", value: file.path, view: "changes" });
      return "opened";
    }
    return openFile ? openFile(target) : "missing";
  };
  return (
    <ProseOpener value={openFile || change ? openCitation : null}>
      <div className="catch-finding">
        {c.check && c.check !== c.what && <div className="mb-1 text-xs text-fg-2">Unmet check · <strong>{c.check}</strong></div>}
        <Prose text={c.what} />
        {c.where && !c.what.includes(c.where) && <div className="catch-source"><Prose text={c.where} /></div>}
        <aside className="catch-note">
          <p>{c.in} · {stage.where}{c.task && <> on {task ? <button className="text-accent underline underline-offset-2" onClick={() => dispatch({ type: "focus", kind: "task", value: task.id, view: "plan" })}>task {task.id}</button> : <>task {c.task}</>}</>} · {c.then.replace(/[.]+$/, "")}.</p>
          {c.later && <><p>Estimated rework if found later: <strong>{fmtHours(c.later.hours)}</strong> of agent time and <strong>{fmtUsd(c.later.usd)}</strong> in tokens at list price.</p>
            {c.later.basis && <details><summary>Estimate basis · {c.estimatedByLead ? "Project Lead" : names(c.by)}</summary><Prose text={c.later.basis} /></details>}</>}
          {!c.later && <p>Rework estimate pending.</p>}
        </aside>
      </div>
    </ProseOpener>
  );
}

export function Catches() {
  const { mission: m, dispatch } = useStore();
  const catches = m.catches ?? [];
  const { total, by } = tally(catches);

  // With no reviewer on the team nobody is placed to catch anything, and the page says so rather than "not yet".
  const reviewed = m.team.some((r) => r.kind === "reviewer" || r.kind === "lead");
  if (!catches.length) return (
    <div className="page">
      <h2 className="m-0 text-[15px] font-semibold leading-5 text-fg">Catches</h2>
      {reviewed ? (
        <p className="mt-1.5 max-w-[62ch] text-sm leading-5 text-fg-2">
          Nothing caught yet. When one agent finds a problem in another's plan, change or update, it is listed here
          with who found it and what it would have cost to find later.
        </p>
      ) : (
        <>
          <p className="mt-1.5 max-w-[62ch] text-sm leading-5 text-fg-2">
            Nothing caught, and this team has no reviewer, so no agent checks another's work. Catches are listed
            here once a reviewer is on the team.
          </p>
          {m.phase !== "done" && (
            <button className="btn sm mt-3" onClick={() => dispatch({ type: "sheet", sheet: { kind: "add-agent" } })}>Add a reviewer</button>
          )}
        </>
      )}
    </div>
  );

  const figures = [
    { n: String(total.count), of: total.count === 1 ? "problem caught" : "problems caught" },
    { n: total.estimated ? fmtHours(total.hours) : "—", of: "estimated agent time" },
    { n: total.estimated ? fmtUsd(total.usd) : "—", of: "estimated token cost" },
  ];

  return (
    <div className="page catches">
      <section aria-labelledby="catch-total">
        <h2 id="catch-total" className="m-0 mb-2.5 text-[15px] font-semibold leading-5 text-fg">Caught so far</h2>
        <dl className="catch-figures">
          {figures.map((f) => <div key={f.of}><dt>{f.n}</dt><dd>{f.of}</dd></div>)}
        </dl>
        <p className="m-0 mt-2 text-xs leading-[18px] text-fg-3">
          Estimates cover extra agent time and token cost at list price if the problem were found later. The Project Lead fills in missing estimates. {total.estimated} of {total.count} {total.count === 1 ? "has" : "have"} an estimate.
        </p>
      </section>

      <section aria-labelledby="catch-agents" className="mt-7">
        <h2 id="catch-agents" className="m-0 mb-2.5 text-[15px] font-semibold leading-5 text-fg">By agent</h2>
        <table className="catch-table">
          <thead>
            <tr><th scope="col">Agent</th><th scope="col">Caught</th><th scope="col">Est. rework</th><th scope="col">Est. token cost</th></tr>
          </thead>
          <tbody>
            {by.map((a) => (
              <tr key={a.who}>
                <th scope="row"><span className="flex items-center gap-2"><RoleAvatar role={roleOf(m, a.who)} size="sm" />{a.who}</span></th>
                <td>{a.count}</td>
                {a.estimated ? <><td>{fmtHours(a.hours)}</td><td>{fmtUsd(a.usd)}</td></> :
                  <td colSpan={2}>Awaiting estimate</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">{total.estimated < total.count ? `Total (${total.estimated} of ${total.count} estimated)` : "Total"}</th><td>{total.count}</td><td>{total.estimated ? fmtHours(total.hours) : "—"}</td><td>{total.estimated ? fmtUsd(total.usd) : "—"}</td></tr>
          </tfoot>
        </table>
        {by.some((a) => a.count > 0) && catches.some((c) => c.by.length > 1) && (
          <p className="m-0 mt-2 text-xs leading-[18px] text-fg-3">A catch two agents made counts for both, and its estimate is split between them.</p>
        )}
      </section>

      <section aria-labelledby="catch-list" className="mt-7">
        <h2 id="catch-list" className="m-0 mb-2.5 text-[15px] font-semibold leading-5 text-fg">Everything caught</h2>
        <ol className="catch-list">
          {[...catches].reverse().map((c) => {
            const cs = c.csId ? m.changeSets.find((x) => x.id === c.csId) : undefined;
            return (
              <li key={c.id}>
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                  <ShieldCheck size={14} className={c.state === "fixed" ? "text-ok" : "text-warn"} aria-hidden />
                  {c.by.map((w) => <RoleTag key={w} id={roleOf(m, w).id} title={w} />)}
                  <span className="text-fg-2">caught this</span>
                  <span className="text-fg-3">{stageWords[c.stage].label} · {c.time}</span>
                  <span className={`ml-auto ${c.state === "fixed" ? "text-ok" : "text-warn"}`}>{c.state === "fixed" ? "Fixed" : "Being fixed"}</span>
                </div>
                <CatchBody c={c} />
                {cs && (
                  <button className="mt-1.5 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    onClick={() => dispatch({ type: "focus", kind: "branch", value: cs.branch, view: "changes" })}>
                    Open the change <ArrowRight size={12} />
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

// The Briefing's line for a catch names everyone who made it: the first is the entry's author.
export const catchLabel = (c: Catch) => (c.by.length > 1 ? `and the ${names(c.by.slice(1))} caught this` : "caught this");
