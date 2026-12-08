import { useState } from "react";
import { Check } from "lucide-react";
import { Sheet } from "@shiproom/design";
import { providerIssue } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { TerminalCommand } from "../parts/TerminalCommand";

export function ConnectCli({ initial }: { initial?: string }) {
  const { state, dispatch } = useStore();
  const [kind, setKind] = useState(initial || "gemini");
  const [active, setActive] = useState(initial || "");
  const [installer, setInstaller] = useState<string>();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("acp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const api = window.shiproom;
  const p = state.providers.find(p => p.id === active);
  const issue = providerIssue(p);
  const google = kind === "gemini";
  const custom = kind === "custom";
  const needsSource = !!p && p.id.startsWith("acp-");
  const source = (installer ?? p?.installSource)?.trim();
  const install = () => run(async () => {
    if (!p || !api?.installProvider) throw new Error("Open the Mac app to install this provider.");
    await api.installProvider(p.id, needsSource ? source : undefined);
  });
  const close = () => dispatch({ type: "sheet", sheet: null });
  async function run(action: () => Promise<void>) {
    setError(""); setBusy(true);
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  const verify = () => run(async () => {
    if (!api?.verifyProvider || !api.addProvider) throw new Error("Open the desktop app to connect a provider.");
    if (active || (!custom && state.providers.some(p => p.id === kind))) {
      await api.verifyProvider(); setActive(active || kind); return;
    }
    const id = await api.addProvider(google ? "Google Antigravity" : name.trim() || command.trim(), google ? "agy" : command.trim(), google ? [] : args.trim().split(/\s+/).filter(Boolean));
    if (id) setActive(id);
  });
  return <Sheet onClose={close} width={520} title="Connect a provider" subtitle="Choose a provider and check your connection."
    footer={<><button className="btn" disabled={busy} onClick={active ? () => { setActive(""); setError(""); } : close}>{active ? "Back" : "Cancel"}</button><span className="grow" />
      {p?.status === "ready" ? <button className="btn primary" onClick={close}>Done</button> :
        p?.status === "missing" ? <button className="btn primary" disabled={busy || (needsSource && !source)} onClick={install}>{busy ? "Installing…" : "Install " + p.name}</button> :
        <button className="btn primary" disabled={busy || (custom && !command.trim())} onClick={verify}>{busy ? "Checking…" : active ? "Check again" : "Check connection"}</button>}</>}>
    {!active ? <>
      <div className="field"><label htmlFor="connect-provider">Provider</label><select id="connect-provider" className="select w-full" value={kind} onChange={e => { setKind(e.target.value); setInstaller(undefined); setError(""); }}>
        <option value="gemini">Google Antigravity</option>
        {state.providers.filter(p => p.id !== "gemini").map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="custom">Another ACP-compatible provider…</option>
      </select></div>
      {custom ? <>
        <div className="field"><label htmlFor="connect-name">Display name</label><input className="input w-full" id="connect-name" value={name} onChange={e => setName(e.target.value)} placeholder="OpenCode" maxLength={80} /></div>
        <div className="field"><label htmlFor="connect-exe">Command name</label><input className="input w-full" id="connect-exe" value={command} onChange={e => setCommand(e.target.value)} placeholder="opencode" /></div>
        <div className="field"><label htmlFor="connect-args">ACP startup arguments</label><input className="input w-full" id="connect-args" value={args} onChange={e => setArgs(e.target.value)} /></div>
        <p className="faint">Enter the command your provider documents for ACP over standard input and output.</p>
      </> : <p>Shiproom will look for the provider software on this computer and check whether it can open a session on your account.</p>}
    </> : p && <div aria-live="polite">
      <h3>{p.name}</h3>
      {p.status === "ready" ? <><p><Check size={15} className="inline text-ok" /> Connected through <code>{p.cli}</code>.</p><p>Choose this provider and its model on any team member. All roles can use the same account.</p></> :
        <><p>{p.status === "missing" ? "Shiproom will install the provider software on this computer and check the connection." : p.status === "signed-out" ? "Finish sign-in with the provider, then check again." : issue?.text}</p>
          {p.status === "missing" ? (needsSource && <div className="field">
            <label htmlFor="provider-installer">Provider’s npm package or HTTPS shell installer URL</label>
            <input id="provider-installer" className="input w-full" value={installer ?? p.installSource ?? ""} onChange={e => setInstaller(e.target.value)} />
          </div>) :
            api?.providerLogin && ["gemini", "claude", "codex"].includes(p.id) && p.status === "signed-out" ? <button className="btn" onClick={() => run(async () => { await api.providerLogin!(p.id); })}>Sign in with {p.id === "gemini" ? "Google" : p.name} in Terminal</button> :
            <>{p.fix && <TerminalCommand command={p.fix} />}{p.help && <p><a href={p.help} target="_blank" rel="noreferrer">Provider setup guide ↗</a></p>}</>}

        </>}
    </div>}
    {error && <p role="alert" className="text-risk">{error}</p>}
  </Sheet>;
}
