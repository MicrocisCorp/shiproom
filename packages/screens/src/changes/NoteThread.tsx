// A reviewer note as a thread with a visible lifecycle: open → fixing → fixed, or dismissed / follow-up task.
// Every step shows who did it and when. A note that fails a check travels in the round's one list; a suggestion
// doesn't block, so it carries the owner's actions instead.
import { useState } from "react";
import { Check, CircleDot, CircleSlash, ListPlus, Send, Undo2 } from "lucide-react";
import { Star } from "@shiproom/design";
import type { ReviewNote } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { markLinked } from "../shell/links";

const statusUi = {
  open: { label: "Open", cls: "text-warn", icon: <CircleDot size={12} /> },
  fixing: { label: "Being fixed by the Full-Stack Engineer", cls: "text-accent", icon: <Star /> },
  fixed: { label: "Fixed", cls: "text-ok", icon: <Check size={12} /> },
  dismissed: { label: "Dismissed", cls: "text-fg-3", icon: <CircleSlash size={12} /> },
  deferred: { label: "Follow-up task 4.4", cls: "text-review", icon: <ListPlus size={12} /> },
} as const;

export function NoteThread({ n, csId, path, blocking }: { n: ReviewNote; csId: string; path: string; blocking: boolean }) {
  const { mission, dispatch, toast } = useStore();
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const st = n.status ? statusUi[n.status] : null;
  const rv = mission.reviews[csId];
  const label = n.severity === "praise" ? "✓ looks good" : n.severity === "low" ? "suggestion" : blocking ? "must fix" : "change";
  const act = (act: "apply" | "dismiss" | "defer") => {
    dispatch({ type: "note-act", csId, path, line: n.line, role: n.role, act, reason });
    if (act === "defer") toast("Added as task 4.4 in milestone 4.", "success");
    setDismissing(false);
  };
  return (
    <div className="note" data-note={`${path}:${n.line}:${n.role}`}>
      <span className={`sev ${n.severity}`}>{label}</span>
      <div className="grow">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <b style={{ fontSize: 12.5 }}>{n.role}</b>
          {st && <span className={`inline-flex items-center gap-1 text-xs ${st.cls}`}>{st.icon}{st.label}</span>}
          {n.failsCheck && (
            <button className="text-xs text-risk underline decoration-current/30 underline-offset-2 hover:decoration-current"
              onClick={() => markLinked(document.querySelector(`[data-check="${CSS.escape(csId + ":" + n.failsCheck)}"]`))}>
              {n.status !== "fixed" ? "Check not met" : rv && rv.stage !== "met" ? "Fix landed, re-check pending" : "Check now met"}: {n.failsCheck.toLowerCase()}
            </button>
          )}
        </div>
        <div className="muted" style={{ marginTop: 2 }}>{n.text}</div>
        {n.trail && n.trail.length > 0 && (
          <ol className="mt-1.5 flex list-none flex-col gap-0.5 border-l border-line pl-2.5 text-2xs text-fg-3">
            {n.trail.map((t, i) => <li key={i}><span className="tabular-nums">{t.at}</span> · <span className="text-fg-2">{t.who}</span> · {t.what}</li>)}
          </ol>
        )}
        {n.status === "open" && n.failsCheck && <div className="mt-1.5 text-2xs text-fg-3">{rv?.stage === "owner" ? `Still not met after round ${rv.round}. There is no further round: it is waiting for your decision.` : rv?.waived ? "Merged with this not met, on your decision. Its follow-up task is on the plan." : "Goes to the Full-Stack Engineer when the round closes, in one list with every other not-met item."}</div>}
        {n.status === "open" && !n.failsCheck && !dismissing && (
          <div className="mt-2 flex gap-1.5">
            <button className="btn sm primary" onClick={() => act("apply")}><Send size={12} /> Send to Full-Stack Engineer</button>
            <button className="btn sm" onClick={() => act("defer")}><ListPlus size={12} /> Make follow-up task</button>
            <button className="btn sm ghost" onClick={() => setDismissing(true)}><Undo2 size={12} /> Dismiss</button>
          </div>
        )}
        {dismissing && (
          <div className="mt-2 flex gap-1.5">
            <input autoFocus className="input grow" style={{ height: 26, fontSize: 12.5 }} placeholder="Why? Recorded in the trail" value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") act("dismiss"); }} />
            <button className="btn sm" onClick={() => act("dismiss")}>Dismiss</button>
            <button className="btn sm ghost" onClick={() => setDismissing(false)}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
