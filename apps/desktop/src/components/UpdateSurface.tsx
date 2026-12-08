type API=NonNullable<NonNullable<Window["shiproom"]>["updates"]>;
type State=NonNullable<Awaited<ReturnType<API["action"]>>>;
export function UpdateSurface({state:s,gate}:{state:State; gate:boolean}){
  const api=window.shiproom!.updates!;
  if(s.phase==="current" && !gate) return null;
  const waiting=s.phase==="downloading" || s.phase==="restarting";
  const title=s.required?"Shiproom needs an update":"Shiproom "+s.latest+" is available";
  const label=s.phase==="ready"?"Restart to update":s.phase==="downloading"?"Downloading "+s.percent+"%":s.phase==="restarting"?"Restarting…":s.issue?"Retry update":"Download update";
  if (!gate) {
    return <>
      <button className="side-item" title={[title, s.issue || s.reason].filter(Boolean).join(" · ")}
        disabled={waiting} onClick={()=>void api.action(s.phase==="ready"?"install":"download")}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={s.phase==="ready"?"M20 7v5h-5 M19.5 12a7.5 7.5 0 1 0-2.2 5.3":"M12 3v12 m-5-5 5 5 5-5 M4 16v4h16v-4"} /></svg> {label}
      </button>
      {s.issue && <button className="side-item" onClick={()=>void api.action("website")}>Download from website</button>}
    </>;
  }
  return <section className="update-gate" aria-label="Software update"><div className="update-content">
    <div><strong>{title}</strong>
      {(s.required || s.phase==="ready" || s.issue) && <p aria-live="polite">{s.issue || (s.phase==="ready"?"Ready to install on restart.":s.reason || "Update to continue running your team.")}</p>}
    </div>
    <button className="btn primary sm" disabled={waiting} onClick={()=>void api.action(s.phase==="ready"?"install":"download")}>{label}</button>
    {s.issue && <button className="btn sm" onClick={()=>void api.action("website")}>Download from website</button>}
    {gate && <button className="btn sm" disabled={waiting} onClick={()=>void api.action("check")}>Check again</button>}
  </div></section>;
}
