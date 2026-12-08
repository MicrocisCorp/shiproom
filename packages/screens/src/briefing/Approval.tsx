// A question from an agent's tool: it wants to do something the project's level does not cover, and waits for
// the owner. Once answered (or once the turn ended without an answer) it stays in the conversation, settled.
import { ProviderQuestions } from "./ProviderQuestions";
import type { Approval } from "@shiproom/protocol";
import { Ban, Check, CheckCheck, Clock } from "lucide-react";
import { useStore } from "../state/store";

// What it wants to do, in the owner's words, from the tool's own name for it.
const WANTS: Record<string, string> = {
  Bash: "Wants to run", Command: "Wants to run", Edit: "Wants to change", Write: "Wants to write", NotebookEdit: "Wants to change",
  WebFetch: "Wants to open", WebSearch: "Wants to search the web for", Read: "Wants to read", Glob: "Wants to look in", Grep: "Wants to search", Permissions: "Wants",
};
const wants = (tool: string) => WANTS[tool] ?? `Wants to use ${tool}`;

const SETTLED: Record<Exclude<Approval["state"], "waiting">, { icon: typeof Check; text: string; cls: string }> = {
  allowed: { icon: Check, text: "You allowed this once", cls: "text-ok" },
  "allowed-always": { icon: CheckCheck, text: "You allowed this for the rest of the conversation", cls: "text-ok" },
  denied: { icon: Ban, text: "You said no", cls: "text-risk" },
  expired: { icon: Clock, text: "Not answered: the turn ended first", cls: "text-fg-3" },
};

export function ApprovalCard({ a }: { a: Approval }) {
  const { mission: m, dispatch } = useStore();
  if (a.questions) return <ProviderQuestions key={a.request} approval={a} questions={a.questions} />;
  const answer = (allow: boolean, remember = false) => dispatch({ type: "answer-permission", project: m.meta.id, request: a.request, allow, remember });
  const settled = a.state === "waiting" ? null : SETTLED[a.state];
  const why = a.why && a.why.trim() !== a.what.trim() ? a.why : "";
  return (
    <div className={`approval ${settled ? "settled" : ""}`} role={settled ? undefined : "group"} aria-label={settled ? undefined : "Needs your approval"}>
      <div className="text-[13px] leading-5 text-fg-2">{wants(a.tool)}</div>
      {a.what && <div className="approval-what">{a.what}</div>}
      {why && <div className="mt-1.5 text-[13px] leading-5 text-fg-2">{why}</div>}
      {settled ? (
        <div className="approval-foot"><span className={`approval-state ${settled.cls}`}><settled.icon size={13} aria-hidden />{settled.text}</span></div>
      ) : (
        <div className="approval-foot">
          <button type="button" className="btn primary" onClick={() => answer(true)}>Allow</button>
          {a.canRemember && <button type="button" className="btn" onClick={() => answer(true, true)} title="Don't ask again for this in this conversation">Always allow</button>}
          <button type="button" className="btn ml-auto" onClick={() => answer(false)}>Deny</button>
        </div>
      )}
    </div>
  );
}
