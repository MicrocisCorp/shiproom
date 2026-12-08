import { useEffect, useState } from "react";
import { Mic, PhoneCall, PhoneOff } from "lucide-react";
import { useStore } from "../state/store";
import { Sheet } from "@shiproom/design";

export function AddCliSheet() {
  const { dispatch, toast } = useStore();
  const [name, setName] = useState("");
  const [cli, setCli] = useState("");
  const close = () => dispatch({ type: "sheet", sheet: null });
  return (
    <Sheet onClose={close} width={560} title="Add a provider" subtitle="Choose the provider your team will use with your account."
      footer={<><span className="grow" /><button className="btn" onClick={close}>Cancel</button>
        <button className="btn primary" disabled={!cli.trim()} onClick={() => { dispatch({ type: "add-provider", name: name.trim() || cli.trim(), cli: cli.trim() }); close(); toast(`${cli.trim()} found on your PATH and added.`, "provider"); }}>Add</button></>}>
      <div className="field"><label>Name</label><input className="input" style={{ width: "100%" }} value={name} onChange={(e) => setName(e.target.value)} placeholder="OpenCode" /></div>
      <div className="field"><label>Command</label><input className="input" style={{ width: "100%", fontFamily: "var(--ds-mono)" }} value={cli} onChange={(e) => setCli(e.target.value)} placeholder="opencode" /></div>
      <div className="row faint" style={{ fontSize: 12.5, gap: 8 }}>Suggestions:
        {["aider", "opencode", "cursor-agent", "ollama run"].map((c) => <button key={c} className="chip link" onClick={() => { setCli(c); setName(c.split(" ")[0].replace(/^\w/, (x) => x.toUpperCase())); }}>{c}</button>)}
      </div>
    </Sheet>
  );
}

// A preview of the spoken escalation: the Project Lead calls, reads the decision, takes a spoken answer, confirms.
export function CallOverlay() {
  const { state, dispatch, toast } = useStore();
  const m = state.missions.find((x) => x.decisions.some((d) => !x.answers[d.id])) ?? state.missions[0];
  const d = m.decisions.find((x) => !m.answers[x.id]);
  const lines = d ? [
    `Hi, it's your Project Lead for ${m.meta.name}. One decision is holding work.`,
    d.question,
    ...d.options.map((o, i) => `Option ${i + 1}: ${o.label}. ${o.tradeoff}`),
    `${d.raisedBy} recommends option ${d.options.findIndex((o) => o.id === d.recommended) + 1}. Which would you like?`,
  ] : ["Hi, it's your Project Lead. This is a test call. Everything is on track and nothing needs you right now."];
  const [stage, setStage] = useState<"ringing" | "talking" | "done">("ringing");
  const [shown, setShown] = useState(0);
  const [answer, setAnswer] = useState<string | null>(null);
  const close = () => dispatch({ type: "sheet", sheet: null });

  useEffect(() => {
    if (stage !== "talking" || shown >= lines.length) return;
    const t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 400 : 1300);
    return () => clearTimeout(t);
  }, [stage, shown, lines.length]);

  const pick = (optionId: string, label: string) => {
    setAnswer(label);
    if (d && m.meta.id === state.currentId) dispatch({ type: "decide", id: d.id, option: optionId });
  };

  return (
    <div className="scrim">
      <div className="call" role="dialog" aria-label="Call from the Project Lead">
        <div className="call-avatar">N</div>
        <div className="call-name">Project Lead</div><div className="call-sub" style={{ marginTop: 2 }}>{[m.team.find((r) => r.kind === "orchestrator")?.name, m.meta.name].filter(Boolean).join(" · ")}</div>
        <div className="call-sub">{stage === "ringing" ? "WhatsApp audio call…" : answer ? "Decision recorded" : stage === "talking" ? "00:" + String(Math.min(59, shown * 4)).padStart(2, "0") + " · Voice: Calm · Ava" : "Call ended"}</div>
        {stage !== "ringing" && (
          <div className="call-transcript">
            {lines.slice(0, shown).map((l, i) => <p key={i}>{l}</p>)}
            {answer && <p className="you">You: “{answer}”</p>}
            {answer && <p>Got it: {answer}. I'll confirm it in the app and the team will continue. Bye for now.</p>}
          </div>
        )}
        {stage === "talking" && d && shown >= lines.length && !answer && (
          <div className="call-answers">
            <span className="faint row" style={{ gap: 6, fontSize: 12.5 }}><Mic size={12} /> Say an option, or tap:</span>
            {d.options.map((o, i) => <button key={o.id} className="btn sm" onClick={() => pick(o.id, `Option ${i + 1}, ${o.label}`)}>{i + 1}. {o.label}</button>)}
          </div>
        )}
        <div className="call-buttons">
          {stage === "ringing" ? (
            <>
              <button className="call-btn decline" aria-label="Decline" onClick={close}><PhoneOff size={22} /></button>
              <button className="call-btn accept" aria-label="Accept" onClick={() => setStage("talking")}><PhoneCall size={22} /></button>
            </>
          ) : (
            <button className="call-btn decline" aria-label="End call" onClick={() => { close(); if (answer) toast("Your spoken decision was recorded. It's in Decisions.", "success"); }}><PhoneOff size={22} /></button>
          )}
        </div>
        <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>Preview · no real call is placed</div>
      </div>
    </div>
  );
}
