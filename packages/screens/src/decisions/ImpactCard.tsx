import { useEffect, useState } from "react";
import { Check, ChevronDown, ShieldAlert, X } from "lucide-react";
import { StateMark } from "../parts/identity";
import type { Impact } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { Rich, TradeoffModel } from "@shiproom/catalog";


const verdictChip = {
  "push-back": { cls: "red", label: "Architect pushes back" },
  caution: { cls: "amber", label: "Proceed with care" },
  go: { cls: "green", label: "Low impact" },
} as const;

export function ImpactCard({ im }: { im: Impact }) {
  const { dispatch, toast } = useStore();
  const asked = { id: "asked", label: "Do it as I asked", numbers: im.metrics.slice(0, 3).map((x) => `${x.label} ${x.value}`).join(" · ") };
  const [sel, setSel] = useState(im.alternatives.find((a) => a.recommended)?.id ?? "asked");
  const [read, setRead] = useState(false);
  // The options arrive when the Architect finishes measuring; start on its recommendation.
  useEffect(() => { if (im.status === "pending") setSel(im.alternatives.find((a) => a.recommended)?.id ?? "asked"); }, [im.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const [why, setWhy] = useState(false);

  if (im.status === "assessing") {
    return (
      <div className="decision impact">
        <div className="row"><span className="chip accent">Impact check</span><span className="grow" /><span className="faint" style={{ fontSize: 12.5 }}>{im.time}</span></div>
        <h3>You asked: “{im.request}”</h3>
        <div className="drafting">
          {["Measuring what's already built that this touches", "Re-projecting the finish date from current velocity", "Estimating subscription usage and risk", "Looking for a cheaper way to get the same result"].map((s, i) => (
            <div key={s} className="draft-step" style={{ animationDelay: `${i * 0.35}s` }}><StateMark status="working" /> {s}</div>
          ))}
        </div>
      </div>
    );
  }

  if (im.status !== "pending") {
    const alt = im.alternatives.find((a) => a.id === im.chosen);
    return (
      <div className={`decided ${im.status === "cancelled" ? "neutral" : ""}`}>
        {im.status === "cancelled" ? <X size={16} /> : <Check size={16} />}
        <span className="grow">“{im.request}”: <b>{im.status === "confirmed" ? "confirmed as asked" : im.status === "alternative" ? alt?.label : "cancelled, plan unchanged"}</b></span>
        <span style={{ fontWeight: 400, fontSize: 12.5 }}>Decided by you after the impact check</span>
      </div>
    );
  }

  const options = [...im.alternatives, { ...asked, detail: im.changes[0] ?? "", recommended: false, projected: im.asIsProjected, deltaDays: im.asIsDeltaDays }];
  const chosen = options.find((o) => o.id === sel)!;
  const headline = im.metrics.slice(0, 2).map((x) => `${x.label.toLowerCase()} ${x.value}`).join(", ");

  const confirm = () => {
    if (sel === "asked") dispatch({ type: "impact-resolve", id: im.id, outcome: "confirmed" });
    else dispatch({ type: "impact-resolve", id: im.id, outcome: "alternative", alt: sel });
    toast("Confirmed. The Architect has updated the plan and told the team.", "success");
  };

  return (
    <div className={`decision impact ${im.verdict}`}>
      <div className="row">
        <span className={`chip ${verdictChip[im.verdict].cls}`}>{im.verdict === "push-back" && <ShieldAlert size={11} />}{verdictChip[im.verdict].label}</span>
        <span className="grow" />
        <span className="faint" style={{ fontSize: 12.5 }}>{im.time}</span>
      </div>
      <h3>You asked: “{im.request}”</h3>

      <div className="stance">
        <p className="selectable"><Rich text={im.stance} /></p>
      </div>

      <div className="impact-cols">
        <div>
          <div className="section-title">What would change</div>
          <ul className="impact-list">{im.changes.map((c) => <li key={c}><Rich text={c} /></li>)}</ul>
        </div>
        <div>
          <div className="section-title">Risks</div>
          {im.risks.map((r) => (
            <div key={r.text} className="risk">
              <span className={`chip ${r.likelihood === "High" ? "red" : r.likelihood === "Medium" ? "amber" : "green"}`}>{r.likelihood}</span>
              <div><div><Rich text={r.text} /></div><div className="faint" style={{ fontSize: 12.5 }}>{r.effect}</div></div>
            </div>
          ))}
        </div>
      </div>

      <div className="section-title" style={{ marginTop: 6 }}>Your options</div>
      <div className="options" role="radiogroup" aria-label="Options">
        {options.map((o) => (
          <button key={o.id} role="radio" aria-checked={sel === o.id} className={`option ${sel === o.id ? "sel" : ""}`} onClick={() => { setSel(o.id); setRead(false); }}>
            <span className="radio" />
            <span>
              <span className="o-title">{o.label}{o.recommended && <span className="rec">Architect recommends</span>}</span>
              {o.id !== "asked" && <div className="o-line"><span className="o-detail">{o.detail}</span></div>}
            </span>
          </button>
        ))}
      </div>

      {im.model && <TradeoffModel spec={im.model} options={[{ id: "today", label: "Keep the plan as it is" }, ...options.map((o) => ({ id: o.id, label: o.label }))]} after={sel} />}

      <button className="why" onClick={() => setWhy(!why)}><ChevronDown size={12} style={{ transform: why ? "rotate(180deg)" : undefined }} /> How the Architect measured this</button>
      {why && <ul className="impact-list faint" style={{ marginTop: 4 }}>{im.basis.map((b) => <li key={b}>{b}</li>)}</ul>}

      <label className="ack">
        <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
        <span>{sel === "asked" ? <>I've read the impact and accept it: {headline}, projected finish <b>{im.asIsProjected}</b>.</> : <>I've read the impact. Go with: <b>{chosen.label}</b> ({chosen.numbers}).</>}</span>
      </label>
      <div className="decision-foot">
        <button className={`btn ${sel === "asked" && im.verdict === "push-back" ? "danger-solid" : "primary"}`} disabled={!read} onClick={confirm}>
          {sel === "asked" ? "Confirm as I asked" : "Confirm this option"}
        </button>
        <button className="btn" onClick={() => { dispatch({ type: "impact-resolve", id: im.id, outcome: "cancelled" }); toast("Cancelled. Nothing changed."); }}>Cancel request</button>
        <span className="grow" />
      </div>
    </div>
  );
}
