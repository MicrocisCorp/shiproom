import { useState } from "react";
import { Star } from "@shiproom/design";
import { providerIssue, type Provider } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { TerminalCommand } from "./TerminalCommand";

export function useProviderFix(p: Provider) {
  const { state, dispatch, toast } = useStore();
  const issue = providerIssue(p);
  const [installing, setInstalling] = useState(false);
  const canInstall = !state.scripted && p.status === "missing" && !!window.shiproom?.installProvider;
  const canLogin = !state.scripted && p.status === "signed-out" && !!window.shiproom?.providerLogin && ["gemini", "claude", "codex"].includes(p.id);
  const run = async () => {
    if (canLogin) {
      try { await window.shiproom!.providerLogin!(p.id); } catch (e) { toast(e instanceof Error ? e.message : String(e), "error"); }
      return;
    }
    if (canInstall) {
      if (p.id.startsWith("acp-") && !p.installSource) {
        dispatch({ type: "sheet", sheet: { kind: "add-cli", provider: p.id } });
        return;
      }
      setInstalling(true);
      try { await window.shiproom!.installProvider!(p.id); }
      catch (e) { toast(e instanceof Error ? e.message : String(e), "error"); }
      finally { setInstalling(false); }
      return;
    }
    if (!issue || p.fixing) return;
    dispatch({ type: "provider-fix", id: p.id });
    if (!state.scripted) return toast(`Looking for ${p.name} again…`, "provider");
    toast(issue.cta === "Update" ? `Updating ${p.name} ${p.version} → ${p.latest} with its own updater…` : issue.cta === "Install" ? `Installing ${p.name} with its own installer…` : `Opening ${p.name}'s sign-in…`, "provider");
  };
  // What the owner does themselves, in a terminal, where there is one command for it.
  const how = !issue || state.scripted ? null : p.fix ? <>Run <code className="font-mono text-fg">{p.fix}</code> in a terminal.</> : issue.cta === "Install" ? <>Install it, then check again.</> : null;
  return { issue, run, how, canInstall, canLogin, installing, real: !state.scripted };
}

// With real agents: the command that puts it right, ready to copy, and the vendor's own page. Shiproom looks
// again by itself when the owner comes back to the window, so there is nothing else to press.
export function ProviderSteps({ p, className = "" }: { p: Provider; className?: string }) {
  const { state } = useStore();
  const issue = providerIssue(p);
  if (!issue || state.scripted || (p.status === "missing" && window.shiproom?.installProvider) || (!p.fix && !p.help)) return null;
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-fg-2 ${className}`}>
      {p.fix && <TerminalCommand command={p.fix} />}
      {p.help && <a className="text-accent hover:underline" href={p.help} target="_blank" rel="noreferrer">{issue.cta === "Install" ? "Install guide" : "Help"} ↗</a>}
    </span>
  );
}

export function ProviderFix({ p, compact }: { p: Provider; compact?: boolean }) {
  const { issue, run, how, real, canInstall, canLogin, installing } = useProviderFix(p);
  if (!issue) return null;
  return (
    <span className={`inline-flex items-center gap-2 ${compact ? "text-2xs" : "text-xs"} text-warn`}>
      {!compact && <span>{issue.text}{how && !real && <>. {how}</>}</span>}
      <button className="chip link amber" disabled={p.fixing || installing} onClick={(e) => { e.stopPropagation(); run(); }}>
        {canLogin ? "Sign in" : canInstall ? (installing ? "Installing…" : "Install " + p.name) : real ? <>Check again</> : p.fixing ? <><Star /> {issue.cta === "Update" ? "Updating" : "Working"}…</> : <>{issue.cta} {p.name.split(" ")[0]} →</>}
      </button>
    </span>
  );
}
