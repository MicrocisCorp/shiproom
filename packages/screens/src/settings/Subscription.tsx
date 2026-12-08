import { Sheet } from "@shiproom/design";
import { useEffect, useRef, useState } from "react";

const planPrice = "$9.99 USD/month";

export function Subscription({ onDismiss }: { onDismiss?: () => void } = {}) {
  const [status, setStatus] = useState<{active: boolean; status: string; sandbox: boolean; legacy?: boolean; trialEndsAt?: number}>();
  const [email,setEmail] = useState("");
  const [code,setCode] = useState("");
  const [sent,setSent] = useState(false);
  const [license, setLicense] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const billing = window.shiproom!.billing!;
  useEffect(() => {
    let mounted = true;
    const refresh = () => { billing("status").then(value => { if (mounted) setStatus(value); })
      .catch(() => { if (mounted) setNotice("Could not check your Shiproom plan."); }); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { mounted = false; window.removeEventListener("focus", refresh); };
  }, [billing]);
  async function act(op: "logout" | "verify" | "code" | "buy" | "portal" | "copy" | "restore" | "status") {
    setBusy(true);
    setNotice("");
    try {
      const next = await billing(op, op === "restore" ? license : op === "code" ? email.trim() : op === "verify" ? code.trim() : undefined);
      if (op === "code") { setSent(true); setNotice("Check your inbox for the six-digit code."); return; }
      setStatus(next);
      if (op === "verify") {
        setCode(""); setSent(false);
        setNotice(next.active ? "Access restored." : next.status === "verified" ? "Signed in. Your free week starts when you run the team." : "Signed in.");
      }
      window.dispatchEvent(new Event("shiproom-access-changed"));
      setLicense("");
      if (op === "copy") setNotice("License copied. Store it privately to restore access on another Mac.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not update your Shiproom plan."); }
    finally { setBusy(false); }
  }
  const store = window.shiproom?.storeEdition;
  const signIn = status?.status === "signed-out";
  const free = status?.status === "free";
  const paymentRequired = status?.status === "payment-required";
  const subscribed = !!status?.active && !free;
  const end = status?.trialEndsAt && new Date(status.trialEndsAt * 1000).toLocaleDateString();
  return <section aria-label="Shiproom plan">
    {!onDismiss && <h3 className="group-title">{free ? "Your free week" : "Your Shiproom plan"}</h3>}
    <p className="group-sub">{free ? <>Your coding team is free{end ? ` through ${end}` : " for one week"}. After that, you can upgrade for <strong>{planPrice}</strong>.</> :
      paymentRequired ? "Your existing subscription needs attention. Open billing to resolve it." : signIn ? "Use your email to start a free week or restore an existing subscription." : status?.status === "verified" ? "Your free week starts the first time you run the team. No card required." : subscribed ? (status?.status === "trialing" ? "Your trial ends " + end + "." : "Your paid plan is active.") :
      "Think of it as a cup of coffee. We appreciate your support as we build Shiproom."}</p>
    {status?.sandbox && !free && <p className="group-sub">Test checkout · No real charges</p>}
    {signIn && <form className="my-3 flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void act(sent ? "verify" : "code"); }}>
      <label className="field">{sent ? "Code sent to " + email : "Email address"}
        {sent ? <input className="input" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required value={code} onChange={e=>setCode(e.target.value)} /> :
          <input type="email" className="input" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} />}
      </label>
      <button className="btn primary" disabled={busy}>{sent ? "Verify code" : "Continue with email"}</button>
      {sent && <button className="btn" type="button" disabled={busy} onClick={()=>{setSent(false);setCode("");setNotice("");}}>Request another code</button>}
    </form>}
    <div className="flex flex-wrap items-center gap-3">
      {status && !signIn && !free && <button className="btn primary" disabled={busy || !status} onClick={() => void act(subscribed || paymentRequired ? "portal" : "buy")}>{subscribed || paymentRequired ? "Manage billing" : status?.status === "open" ? "Continue checkout" : `Upgrade · ${planPrice}`}</button>}
      {status && !signIn && !status.legacy && !onDismiss && <button className="btn" disabled={busy} onClick={() => void act("logout")}>Sign out</button>}
      {onDismiss && <button className="btn" onClick={onDismiss}>Keep browsing</button>}
      {subscribed && status?.legacy && <button className="btn" disabled={busy} onClick={() => void act("copy")}>Copy recovery license</button>}
      {!status && notice && <button className="btn" onClick={() => void act("status")}>Retry</button>}
    </div>
    {status && !free && !subscribed && <p className="mt-2 text-xs text-fg-2">Your AI provider plans are separate.</p>}
    {store && !signIn && <button className="btn" disabled={busy} onClick={()=>void act("restore")}>Restore Apple purchases</button>}
    {!store && !subscribed && <details className="mt-4"><summary className="cursor-pointer text-sm text-fg-2">Have a recovery license?</summary>
      <form className="mt-2 flex items-end gap-2" onSubmit={e => { e.preventDefault(); void act("restore"); }}>
        <label className="field">Recovery license<input className="input" type="password" autoComplete="off" value={license} onChange={e => setLicense(e.target.value)} /></label>
        <button className="btn" disabled={busy || !license}>Restore access</button>
      </form></details>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}

export function UpgradePrompt() {
  const [open, setOpen] = useState(false);
  const [expired, setExpired] = useState(false);
  const dismissed = useRef(false);
  useEffect(() => {
    const billing = window.shiproom?.billing;
    if (!billing) return;
    let timer: ReturnType<typeof setTimeout>;
    let mounted = true;

    async function refresh() {
      const result = await billing!("status").catch(() => null);
      if (!mounted || !result) return;
      setExpired(result.status === "expired");
      clearTimeout(timer);
      if (result.status === "free" && result.trialEndsAt) {
        timer = setTimeout(refresh, Math.max(1, result.trialEndsAt * 1000 - Date.now()));
      }
      if (result.active || result.status === "verified") setOpen(false);
      else if (result.status === "expired" && !dismissed.current) setOpen(true);
    }
    const show = () => { setOpen(true); void refresh(); };
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("shiproom-access-changed", refresh);
    window.addEventListener("shiproom-upgrade", show);
    return () => {
      mounted = false; clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("shiproom-access-changed", refresh);
      window.removeEventListener("shiproom-upgrade", show);
    };
  }, []);
  const dismiss = () => { dismissed.current = true; setOpen(false); };
  return open ? <Sheet title={expired ? "Your free week has ended" : "Your Shiproom access"} subtitle="You can always open your projects and read their history." width={440} onClose={dismiss}>
    <Subscription onDismiss={dismiss} />
  </Sheet> : null;
}
