import { Check, X } from "lucide-react";
import { useState } from "react";
import { validAnswers, type Approval, type ProviderQuestion } from "@shiproom/protocol";
import { useStore } from "../state/store";

// This provider sends a tool confirmation as a single-choice question.
function reviewRequest(approval: Approval, questions: ProviderQuestion[]) {
  const [q] = questions;
  const tool = "Run mcp_shiproom_report_review";
  if (questions.length !== 1 || approval.tool !== tool || !q.prompt.startsWith(tool + "\n") ||
      q.multiple || q.other || q.secret || q.options.length !== 2 ||
      !["Allow", "Deny"].every(label => q.options.some(o => o.label === label))) return;
  try {
    const payload = JSON.parse(q.prompt.slice(tool.length));
    if (typeof payload.task !== "string" || !Array.isArray(payload.checks) || !payload.checks.length ||
        !payload.checks.every((c: Record<string, unknown>) => typeof c?.check === "string" && typeof c.met === "boolean")) return;
    return { task: payload.task as string, checks: payload.checks as { check: string; met: boolean; why?: unknown }[] };
  } catch { return; }
}

export function ProviderQuestions({ approval, questions }: { approval: Approval; questions: ProviderQuestion[] }) {
  const { mission, dispatch } = useStore();
  const [selected, setSelected] = useState<string[][]>(() => questions.map(() => []));
  const [written, setWritten] = useState<string[]>(() => questions.map(() => ""));
  const answers = selected.map((row, i) => written[i] ? [...row, written[i]] : row);
  const send = (allow: boolean) => dispatch({ type: "answer-permission", project: mission.meta.id,
    request: approval.request, allow, answers: allow ? answers : undefined });
  const waiting = approval.state === "waiting";
  const report = reviewRequest(approval, questions);
  if (report) {
    const failed = report.checks.filter(c => !c.met).length;
    const choose = (label: string) => dispatch({ type: "answer-permission", project: mission.meta.id,
      request: approval.request, allow: true, answers: [[label]] });
    return <section className={`approval ${waiting ? "" : "settled"}`}>
      <h3 className="m-0 text-[13px] font-semibold">{waiting ? "Submit review" : "Review submission"} · Task {report.task}</h3>
      <p className="mt-1 text-xs text-fg-2">{failed ? `${failed} of ${report.checks.length} checks need attention.` : `All ${report.checks.length} checks passed.`}</p>
      <ul aria-label="Review checklist" className="my-2 list-none space-y-1 text-xs">{report.checks.map((c, i) =>
        <li key={i} className="flex items-start gap-2">
          {c.met ? <Check size={14} className="mt-px shrink-0 text-ok" aria-label="Met" /> : <X size={14} className="mt-px shrink-0 text-risk" aria-label="Not met" />}
          {c.check}
        </li>)}</ul>
      <details className="mt-2 text-xs">
        <summary className="text-fg-2">Supporting evidence</summary>
        {report.checks.map((c, i) => typeof c.why === "string" && <p key={i} className="my-2 text-fg-2"><strong>{c.check}</strong> · {c.why}</p>)}
        <details><summary>Original provider request</summary><pre className="approval-what">{questions[0].prompt}</pre></details>
      </details>
      {waiting ? <div className="approval-foot">
        <button className="btn primary" onClick={() => choose("Allow")}>Allow submission</button>
        <button className="btn" onClick={() => choose("Deny")}>Deny</button>
      </div> : <p className="mt-2 text-xs text-fg-2">{approval.state === "expired" ? "Not submitted · the request expired" : approval.answers?.[0]?.includes("Allow") ? "Submission allowed" : "Submission declined"}</p>}
    </section>;
  }
  return <form className="approval grid gap-3" onSubmit={e => { e.preventDefault(); if (waiting && validAnswers(questions, answers)) send(true); }}>
    {questions.map((q, i) => <fieldset key={i} className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1 text-sm font-medium">{q.prompt}</legend>
      {waiting ? <>
        {q.options.map((o, j) => <label key={j} className="flex items-baseline gap-2 py-1">
          <input type={q.multiple ? "checkbox" : "radio"} name={approval.request + "-" + i} checked={selected[i]?.includes(o.label) ?? false} onChange={e => {
            const next = e.target.checked;
            setSelected(all => all.map((row, n) => n !== i ? row : q.multiple ? (next ? [...row, o.label] : row.filter(s => s !== o.label)) : [o.label]));
            if (!q.multiple) setWritten(all => all.map((value,n) => n === i ? "" : value));
          }} /><span>{o.label}{o.description && <small className="block text-fg-2">{o.description}</small>}</span>
        </label>)}
        {q.other && <label className="field">{q.options.length ? "Other answer" : "Your answer"}<input className="input" type={q.secret ? "password" : "text"} autoComplete="off" value={written[i]} onChange={e => {
          const text = e.target.value;
          setWritten(all => all.map((value, n) => n === i ? text : value));
          if (!q.multiple && text) setSelected(all => all.map((row,n) => n === i ? [] : row));
        }} /></label>}
      </> : <span className="text-fg-2">{approval.state === "expired" ? "Request expired" : approval.state === "denied" ? "Declined" :
        q.secret ? "Private answer sent" : approval.answers?.[i]?.join(", ")}</span>}
    </fieldset>)}
    {waiting && <div className="flex gap-2"><button className="btn primary" disabled={!validAnswers(questions, answers)}>Send answer</button>
      <button type="button" className="btn" onClick={() => send(false)}>Decline</button></div>}
  </form>;
}
