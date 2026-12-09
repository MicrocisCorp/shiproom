import { providerIdentity } from "@shiproom/protocol";
import type { AppearanceMode } from "../host/folder";
import { Subscription } from "./Subscription";
import type { Rule } from "@shiproom/protocol";
import { useEffect, useState, type ReactNode } from "react";
import { Bell, Bot, Check, ChevronRight, FolderGit2, Library, ListChecks, MessageCircle, Monitor, Phone, PhoneCall, Plus, ScrollText, ShieldCheck, TerminalSquare, Scale } from "lucide-react";
import { type AgentTemplate } from "@shiproom/domain";
import { blankTemplate } from "@shiproom/role-packs";
import { useStore } from "../state/store";
import { providerIssue, type Provider } from "@shiproom/protocol";
import { useModels } from "../parts/models";
import { agentUsage, fmtTokens, usageNote } from "../parts/usage";
import { ProviderFix, ProviderSteps } from "../parts/ProviderFix";
import { TerminalCommand } from "../parts/TerminalCommand";
import { Segmented, Toggle } from "@shiproom/design";
import { ModelBadge, ProviderMark, RoleAvatar } from "../parts/identity";

export function Settings() {
  const { state, dispatch } = useStore();
  // A section is listed only where it changes something: the library and the autonomy rules are for a team
  // that runs, and nothing but the preview's script calls the owner yet.
  const all: { id: string; label: string; icon: ReactNode; when?: boolean }[] = [
    { id: "providers", label: "Providers", icon: <TerminalSquare size={15} /> },
    { id: "appearance", label: "Appearance", icon: <Monitor size={15} />, when: !!window.shiproom?.appearance },
    { id: "projects", label: "Projects", icon: <FolderGit2 size={15} /> },
    { id: "library", label: "Agent library", icon: <Library size={15} />, when: state.runsTeam },
    { id: "reach", label: "Reach me", icon: <PhoneCall size={15} />, when: state.scripted || state.runsTeam },
    { id: "autonomy", label: "Autonomy", icon: <ShieldCheck size={15} />, when: state.runsTeam },
    { id: "about", label: "About & licence", icon: <Scale size={15} /> },
  ];
  const nav = all.filter((n) => n.when !== false);
  const section = nav.some((n) => n.id === state.settingsSection) ? state.settingsSection : "providers";
  return (
    <div className="settings">
      <nav className="settings-nav">
        {nav.map((n) => (
          <button key={n.id} className={`side-item ${section === n.id ? "active" : ""}`} onClick={() => dispatch({ type: "view", view: "settings", section: n.id })}>{n.icon} {n.label}</button>
        ))}
      </nav>
      <div style={{ overflow: "auto" }}>
        <div className="page" style={{ maxWidth: 780, margin: 0 }}>
          {section === "providers" && <Providers />}
          {section === "appearance" && <Appearance />}
          {section === "projects" && <Projects />}
          {section === "library" && <AgentLibrary />}
          {section === "reach" && (state.scripted ? <Reach /> : <>
            <h3 className="group-title">Mac notifications</h3>
            <p className="group-sub">When Shiproom is in the background, a decision, permission request, or blocked task can send a notification. Click it to open the project. Manage delivery in System Settings → Notifications → Shiproom.</p>
          </>)}
          {section === "autonomy" && <Autonomy />}
          {section === "about" && <><About />{window.shiproom?.billing && <Subscription />}</>}
        </div>
      </div>
    </div>
  );
}

function Appearance() {
  const api = window.shiproom!.appearance!;
  const [mode, setMode] = useState<AppearanceMode>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    const unsubscribe = api.listen(next => { current = false; setMode(next); });
    api.read().then(next => { if (current) setMode(next); }).catch(() => setError("Could not read the appearance setting."));
    return () => { current = false; unsubscribe(); };
  }, [api]);
  return <>
    <h3 className="group-title">Appearance</h3>
    <p className="group-sub">Choose a theme for Shiproom. System follows your device’s appearance.</p>
    {mode && <Segmented<AppearanceMode> value={mode} options={[{ id: "system", label: "System" }, { id: "light", label: "Light" }, { id: "dark", label: "Dark" }]}
      onChange={next => { setError(""); void api.set(next).catch(() => setError("Could not save the appearance setting.")); }} />}
    {error && <p role="alert">{error}</p>}
  </>;
}

// Another account is the vendor's to sign in to, in its own tool: these are the two commands, in order. Shiproom
// notices the new account when the owner comes back to the window.
function SwitchAccount({ p }: { p: Provider }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Use another account</button>
      {open && (
        <div className="flex basis-full flex-wrap items-center gap-2 pl-[42px] text-xs text-fg-2">
          <span>In a terminal:</span>
          {p.switchAccount!.map((c, i) => <span key={c} className="contents">{i > 0 && <span className="text-fg-3">then</span>}<TerminalCommand command={c} /></span>)}
        </div>
      )}
    </>
  );
}

function Providers() {
  const { state, mission, dispatch, toast } = useStore();
  const { modelName } = useModels();
  const [worktrees, setWorktrees] = useState(true);
  return (
    <>
      <h3 className="group-title">Providers</h3>
      <p className="group-sub">Shiproom connects to the providers on this computer using your existing sign-in. It never stores provider passwords or API keys.{state.scripted && " Agents use the installed version of their provider. Usage only shows on the Briefing when a provider passes 80%."}</p>
      <div className="card group">
        {state.providers.map((p) => (
          <div key={p.cli} className="set-row flex-wrap">
            <ProviderMark id={p.id} />
            <div className="l">
              <b>{p.name} <span className="faint" style={{ fontWeight: 400 }}>{p.version && `· ${p.version}`}</span></b>
              {p.signedIn && <span>{providerIdentity(p) || "Account details unavailable"}</span>}
              <span>{[p.account && `${p.account} account`, p.plan && `${p.plan} plan`, p.status === "ready" && p.windowResets].filter(Boolean).join(" · ")}</span>
              {p.status === "ready" && p.usage !== null && (
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  <div className="progress grow" style={{ height: 5, maxWidth: 260 }}><i style={{ width: `${p.usage * 100}%`, background: `var(--ds-vendor-${p.id}, var(--ds-accent))` }} /></div>
                  <span style={{ fontSize: 12.5 }}>{Math.round(p.usage * 100)}% of window used</span>
                </div>
              )}
              <ProviderSteps p={p} className="mt-2" />
            </div>
            {providerIssue(p) ? <ProviderFix p={p} /> : <span className="chip green"><Check size={11} /> Ready</span>}
            {!state.scripted && !providerIssue(p) && !!p.switchAccount?.length && <SwitchAccount p={p} />}
            {state.scripted && <button className="btn sm" onClick={() => toast(`Opens ${p.cli} in a terminal so you can sign in with the provider directly.`)}>Manage</button>}
          </div>
        ))}
        <div className="set-row">
          <span className="prov-mark" style={{ background: "var(--ds-surface-3)", color: "var(--ds-fg-2)" }}>+</span>
          <div className="l"><b>Add a provider</b><span>Use another provider with your team.</span></div>
          <button className="btn sm" onClick={() => dispatch({ type: "sheet", sheet: { kind: "add-cli" } })}>Add</button>
        </div>
      </div>
      {!state.scripted && <>
        <h3 className="group-title">Provider defaults</h3>
        <p className="group-sub">Code mode applies to the Project Lead and developers across all projects, starting with their next session. Requires a provider version that supports it.</p>
        <div className="card group">{(["claude", "codex"] as const).map(provider => (
          <div className="set-row" key={provider}>
            <ProviderMark id={provider} />
            <label className="l" htmlFor={`code-mode-${provider}`}><b>{provider === "claude" ? "Claude Code" : "Codex"}</b><span>Experimental code mode</span></label>
            <select className="select" id={`code-mode-${provider}`} value={state.providerModes?.[provider] ?? "default"}
              onChange={e => dispatch({ type: "provider-mode", provider, mode: e.target.value as import("@shiproom/protocol").CodeMode })}>
              <option value="default">Provider default</option><option value="on">On</option><option value="off">Off</option>
            </select>
          </div>
        ))}</div>
      </>}
      <h3 className="group-title">Usage by agent · this project</h3>
      <p className="group-sub">Each provider reports token usage for its agents.{state.scripted && " The share of your plan is an estimate: providers don't publish exact subscription quotas."}</p>
      <div className="card group">
        {mission.team.map((r) => { const u = agentUsage(r, state.scripted); const p = state.providers.find((x) => x.id === r.provider); return (
          <div key={r.id} className="set-row">
            <ProviderMark id={r.provider} />
            <div className="l"><b>{r.title}</b><span><span className="model-name">{modelName(r.model)}</span>{p && ` · ${p.name} ${p.plan}`.trimEnd()}</span></div>
            {u.share !== null && <div className="w-40"><div className="progress" style={{ height: 5 }}><i style={{ width: `${Math.min(100, u.share * 100 * 4)}%`, background: `var(--ds-vendor-${r.provider}, var(--ds-accent))` }} /></div></div>}
            <span className="w-28 text-right text-xs tabular-nums">{[fmtTokens(u.tokens), usageNote(u)].filter(Boolean).join(" · ")}</span>
          </div>); })}
      </div>
      {state.scripted && <>
      <h3 className="group-title">Workspace</h3>
      <div className="card group">
        <div className="set-row"><div className="l"><b>Each editing agent gets its own git worktree</b><span>Agents never edit the same files at once. The Project Lead merges a branch into the project branch once every check is met.</span></div><Toggle on={worktrees} label="Worktrees" onChange={setWorktrees} /></div>
        <div className="set-row"><div className="l"><b>Terminal for “Open in Terminal”</b><span>The same live session, outside the app.</span></div><select className="select" defaultValue="terminal"><option value="terminal">Terminal</option><option>iTerm2</option><option>Ghostty</option><option>Warp</option></select></div>
      </div>
      </>}
    </>
  );
}

// The projects Shiproom knows about. Removing one is the only thing here that can't be undone, so it asks first
// and says exactly what goes and what stays.
function Projects() {
  const { state, dispatch, toast } = useStore();
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <>
      <h3 className="group-title">Projects</h3>
      <p className="group-sub">{state.demo
        ? "Demo projects. They are not saved: closing Shiproom puts them back as they were."
        : "Saved on this computer, so they are here when you open Shiproom again. Removing a project takes it off this list; its files are not touched."}</p>
      <div className="card group">
        {state.missions.map((m) => (
          <div className="set-row" key={m.meta.id}>
            <div className="l"><b>{m.sessionParent ? m.sessionTitle || "New session" : m.meta.name}</b><span className="selectable font-mono">{m.meta.repo}</span></div>
            {asking === m.meta.id ? (
              <>
                <span className="max-w-[300px] text-right text-xs leading-[19px] text-fg-2" role="alert">Its plan, decisions and history in Shiproom will be deleted and can't be brought back.</span>
                <button className="btn sm primary" autoFocus onClick={() => setAsking(null)}>Keep</button>
                <button className="btn sm danger" onClick={() => { dispatch({ type: "remove-mission", id: m.meta.id }); setAsking(null); toast(`${m.meta.name} removed from Shiproom. Its files were not touched.`, "remove"); }}>Remove</button>
              </>
            ) : <button className="btn sm ghost danger" disabled={state.sessionJobs?.includes(m.meta.id) || state.missions.some(other => other.sessionParent === m.meta.id)} title="Remove child sessions before removing their project" onClick={() => setAsking(m.meta.id)}>Remove…</button>}
          </div>
        ))}
      </div>
    </>
  );
}

function AgentLibrary() {
  const { state, dispatch } = useStore();
  const edit = (template: AgentTemplate, isNew = false) => dispatch({ type: "sheet", sheet: { kind: "template", template, isNew } });
  return (
    <>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="grow">
          <h3 className="group-title">Agent library</h3>
          <p className="group-sub">The specialists offered when you add an agent. Each has default rules and a checklist. Edit them here to change what new agents start with.</p>
        </div>
        <button className="btn primary" style={{ marginBottom: 10 }} onClick={() => edit({ ...blankTemplate, title: "" }, true)}><Plus size={13} /> New template</button>
      </div>
      <div className="card group">
        {state.templates.map((t) => (
          <div key={t.id} className="set-row clickable" onClick={() => edit(t)}>
            <RoleAvatar role={{ id: t.id, kind: t.kind }} size="sm" />
            <div className="l">
              <b>{t.title} <span className="faint" style={{ fontWeight: 400 }}>· {t.group}</span></b>
              <span>{t.summary}</span>
            </div>
            <span className="faint row" style={{ fontSize: 12.5, gap: 10 }}><span className="row" style={{ gap: 3 }}><ScrollText size={11} /> {t.rules.length}</span><span className="row" style={{ gap: 3 }}><ListChecks size={11} /> {t.checks.length}</span></span>
            <ModelBadge provider={t.provider} model={t.model} />
            <ChevronRight size={14} className="faint" />
          </div>
        ))}
      </div>
    </>
  );
}

function Reach() {
  const { dispatch } = useStore();
  const [push, setPush] = useState(true);
  const [wa, setWa] = useState(true);
  const [call, setCall] = useState(true);
  const [also, setAlso] = useState(true);
  const [how, setHow] = useState<"whatsapp" | "phone">("whatsapp");
  const [after, setAfter] = useState("30");
  return (
    <>
      <h3 className="group-title">How the team reaches you</h3>
      <p className="group-sub">The Project Lead starts gently and only goes further when something is truly waiting on you. A call is a short spoken briefing: it reads the decision, you answer out loud, and it confirms back before anyone acts.</p>
      <div className="card group">
        <div className="set-row"><span className="ladder-step">1</span><Monitor size={16} className="faint" /><div className="l"><b>In the app</b><span>Always. Decisions appear in the Briefing and the sidebar.</span></div><span className="chip">Always on</span></div>
        <div className="set-row"><span className="ladder-step">2</span><Bell size={16} className="faint" /><div className="l"><b>Mac notification</b><span>Immediately, for decisions and finished milestones.</span></div><Toggle on={push} onChange={setPush} label="Mac notification" /></div>
        <div className="set-row"><span className="ladder-step">3</span><MessageCircle size={16} className="faint" /><div className="l"><b>WhatsApp message</b><span>If a decision is still open after 15 min. Reply with the option number.</span></div><Toggle on={wa} onChange={setWa} label="WhatsApp message" /></div>
        <div className="set-row"><span className="ladder-step">4</span><Phone size={16} className="faint" /><div className="l"><b>Voice call</b><span>Only when work is blocked or the deadline is at risk.</span></div><Toggle on={call} onChange={setCall} label="Voice call" /></div>
      </div>

      {call && (
        <div className="card group">
          <div className="set-row"><div className="l"><b>Call me with</b></div><Segmented value={how} onChange={setHow} options={[{ id: "whatsapp", label: "WhatsApp call" }, { id: "phone", label: "Phone call" }]} /></div>
          <div className="set-row"><div className="l"><b>Number</b><span>Verified Nov 24</span></div><input className="input" defaultValue="+1 ••• ••• 4821" style={{ width: 170 }} aria-label="Phone number" /></div>
          <div className="set-row"><div className="l"><b>Call when a blocking decision has waited</b></div><select className="select" value={after} onChange={(e) => setAfter(e.target.value)}><option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hour</option></select></div>
          <div className="set-row"><div className="l"><b>Also call for</b><span>Deadline projected to slip · high-severity security finding · team paused on usage limit</span></div><Toggle on={also} label="Also call" onChange={setAlso} /></div>
          <div className="set-row"><div className="l"><b>Voice</b><span>Fish Audio voice for natural speech. Your own cloned voice is optional.</span></div><select className="select" defaultValue="calm"><option value="calm">Calm · Ava</option><option>Warm · The Architect</option><option>Brisk · Mara</option></select></div>
          <div className="set-row"><div className="l"><b>Quiet hours</b><span>Messages wait. Calls only if you mark a project urgent.</span></div><span className="chip">22:00 – 07:30</span></div>
          <div className="set-row"><div className="l"><b>Try it</b><span>The Project Lead calls you with the decision that's waiting right now.</span></div><button className="btn" onClick={() => dispatch({ type: "sheet", sheet: { kind: "call" } })}><PhoneCall size={13} /> Test call</button></div>
        </div>
      )}
    </>
  );
}

function Autonomy() {
  const { state, mission, dispatch } = useStore();
  const [retries, setRetries] = useState("3");
  if (!state.scripted) return <div className="autonomy-sections">
    <section aria-labelledby="review-timing-heading">
      <h3 className="group-title" id="review-timing-heading">Review timing</h3>
      <p className="group-sub">Applies to {mission.meta.name}.</p>
      <fieldset className="review-timing" aria-labelledby="review-timing-heading">
        {([
          ["handoff", "At handoff", "Reviewers check the finished change before it merges.", "QA spots a missing test when the engineer submits a sign-in fix."],
          ["continuous", "During work and at handoff", "An available reviewer checks work in progress and the team reviews the finished change. This uses additional provider quota.", "A reviewer spots a retry loop while the engineer is editing sign-in."],
        ] as const).map(([mode, label, description, example]) => <label key={mode}>
          <input type="radio" name="review-timing" checked={(mission.reviewMode ?? "handoff") === mode}
            onChange={() => dispatch({ type: "set-review-mode", project: mission.meta.id, mode })} />
          <span><strong>{label}</strong><span>{description}</span><small>Example · {example}</small></span>
        </label>)}
      </fieldset>
    </section>
    <section aria-labelledby="approvals-heading">
      <h3 className="group-title" id="approvals-heading">Team approvals</h3>
      <dl className="approval-stages">
        <div><dt>Before implementation</dt><dd>You approve the plan before the team starts.</dd></div>
        <div><dt>Before merge</dt><dd>Reviewers check the submitted commit. If checks still fail after two rounds, you can request another round, accept the change, or drop it.</dd></div>
      </dl>
    </section>
    <section aria-labelledby="permissions-heading">
      <h3 className="group-title" id="permissions-heading">Agent permissions</h3>
      <p className="group-sub">Set agent permissions in the Briefing. Reviewers have read-only access.</p>
    </section>
  </div>;
  return (
    <>
      <h3 className="group-title">What agents may do without you</h3>
      <p className="group-sub">Approve only what matters. Routine work continues; consequential choices come to you once, with a recommendation.</p>
      <div className="card group">
        {Object.entries(state.autonomy).map(([what, rule]) => (
          <div key={what} className="set-row">
            <div className="l"><b>{what}</b></div>
            <Segmented<Rule> value={rule} onChange={(r) => dispatch({ type: "autonomy", what, rule: r })} options={[{ id: "free", label: "Allowed" }, { id: "review", label: "After review" }, { id: "ask", label: "Ask me" }]} />
          </div>
        ))}
      </div>
      <h3 className="group-title">Tech lead guardrails</h3>
      <div className="card group">
        <div className="set-row"><Bot size={16} className="faint" /><div className="l"><b>Step in after repeated attempts</b><span>Same error or same result this many times in a row.</span></div><select className="select" value={retries} onChange={(e) => setRetries(e.target.value)}><option>2</option><option>3</option><option>5</option></select></div>
        <div className="set-row"><Bot size={16} className="faint" /><div className="l"><b>Drift check</b><span>Confirms every active task still maps to the approved plan.</span></div><select className="select" defaultValue="10"><option value="5">Every 5 min</option><option value="10">Every 10 min</option><option value="30">Every 30 min</option></select></div>
        <div className="set-row"><Bot size={16} className="faint" /><div className="l"><b>Pause the team at subscription usage</b><span>Per provider window. You're told before it happens.</span></div><select className="select" defaultValue="85"><option>75%</option><option value="85">85%</option><option>95%</option></select></div>
      </div>
    </>
  );
}

function About() {
  const { dispatch } = useStore();
  return (
    <>
      <h3 className="group-title">Shiproom</h3>
      <p className="group-sub">Ship with Confidence</p>
      <UpdateSetting />
      <p className="group-sub">Individual contributors may submit code and role-pack pull requests. Commercial or organisational use and redistribution beyond the contributor grant and GitHub’s platform rights require prior explicit written permission from Microcis LLC.</p>
      <div className="card group">
        <div className="set-row"><div className="l"><b>Your data</b><span>Project state, logs and decisions stay on this computer. Prompts go only to the providers you choose.</span></div></div>
        <div className="set-row"><div className="l"><b>First run</b><span>The welcome, your providers, opening a project, choosing a team and how the team works.</span></div><button className="btn sm" onClick={() => dispatch({ type: "setup", mode: "first-run" })}>Show it again</button></div>
      </div>
    </>
  );
}

function UpdateSetting(){
  const [version,setVersion]=useState("");
  const [note,setNote]=useState("");
  const api=window.shiproom?.updates;
  useEffect(()=>{void api?.action("read").then(s=>setVersion(s?.installed ?? ""));},[api]);
  if(!version || !api) return null;
  return <div className="set-row"><div className="l"><b>Version {version}</b><span role="status">{note}</span></div>
    <button className="btn sm" onClick={async()=>{setNote("Checking…");try {const s=await api.action("check");setNote(s?.issue || (s?.phase==="current"?"You’re up to date.":"An update is available."));}catch{setNote("Couldn’t check for updates.");}}}>Check for updates</button></div>;
}
