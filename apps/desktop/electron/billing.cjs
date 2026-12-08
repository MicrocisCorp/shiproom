const { randomBytes } = require("node:crypto");
const fs = require("node:fs");

const pattern = /^(sr_[a-f0-9]{64})\.(cs_(?:test_|live_)[a-zA-Z0-9]{12,180})$/;
function subscription({ version, file, safeStorage, shell, clipboard, live }) {
  let install;
  function installation() {
    if (!live) return undefined;
    if (!install) {
      const target=file+".installation";
      try { fs.writeFileSync(target,randomBytes(32).toString("hex"),{flag:"wx",mode:0o600}); }
      catch(e){if(e.code!=="EEXIST")return undefined;}
      try {const id=fs.readFileSync(target,"utf8");if(/^[a-f0-9]{64}$/.test(id))install=id;}catch{}
    }
    return install;
  }
  async function reportOpen(days=[]){
    const id=installation();if(!id)return;
    let sessionHeaders={};
    try {
      const account=read(accountFile);
      sessionHeaders=account?.key ? {Authorization:"Bearer "+account.key} : {"X-Shiproom-Session":"signed-out"};
    } catch { /* A locked keychain can still report device activity. */ }
    const response=await fetch("https://www.shiproom.si/v1/usage/open",{method:"POST",headers:{...sessionHeaders,"X-Shiproom-Install":id,"X-Shiproom-Version":version,"X-Shiproom-Platform":process.platform+"-"+process.arch,
        "Content-Type":"application/json"},body:JSON.stringify(days),
      redirect:"error",signal:AbortSignal.timeout(8000)}).catch(()=>null);
    return response?.ok ? response.headers.get("X-Shiproom-Country") : undefined;
  }
  let busy = false;
  let verifiedUntil = 0;
  function read(target = file) {
    try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(target))); }
    catch (error) { if (error.code === "ENOENT") return null; throw new Error("Could not unlock your Shiproom license."); }
  }
  function save(value, target = file) {
    if (!safeStorage.isEncryptionAvailable() || (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text")) throw new Error("Unlock your system keychain to save a license.");
    fs.writeFileSync(target + ".tmp", safeStorage.encryptString(JSON.stringify(value)), { mode: 0o600 });
    fs.renameSync(target + ".tmp", target);
  }
  async function request(route, license, fields = {}) {
    const result = await fetch("https://www.shiproom.si/v1/" + route, { method: "POST",
      headers: { ...(installation()?{"X-Shiproom-Install":install}:{}), "X-Shiproom-Version":version || "0.0.0", "X-Shiproom-Platform":process.platform+"-"+process.arch, Authorization: "Bearer " + license.key, "Content-Type": "application/json" },
      body: JSON.stringify({ session: license.session, ...fields, sandbox: !live }), signal: AbortSignal.timeout(12000), redirect: "error" });
    const data = await result.json();
    if (!result.ok) throw Object.assign(new Error(data.error || "Subscription service unavailable."), { status: result.status });
    if (data.sandbox !== !live) throw new Error("The billing service is configured for a different release.");
    return data;
  }
  async function openStripe(raw, host) {
    const url = new URL(raw);
    if (url.origin !== "https://" + host) throw new Error("Unexpected billing address.");
    await shell.openExternal(url.href);
  }
  const accountFile = file + ".account";
  const signedOut = () => ({ active:false, status:"signed-out", sandbox:!live });
  let pending;
  async function status(use = false) {
    const account = read(accountFile);
    if (account) {
      try {
        const result = await request("account/" + (use ? "start" : "status"), account, use ? {previous:read(file + ".free")?.key} : {});
        verifiedUntil = result.active ? Math.min(performance.now()+300000, result.trialEndsAt ? performance.now()+Math.max(0,result.trialEndsAt*1000-Date.now()) : Infinity) : 0;
        return result;
      } catch (e) { if (e.status !== 401) throw e; fs.rmSync(accountFile,{force:true}); verifiedUntil=0; }
    }
    const legacy = read();
    if (legacy?.session) {
      const result = await request("license",legacy);
      if (result.active) { verifiedUntil=performance.now()+300000; return {...result, legacy:true}; }
    }
    return signedOut();
  }
  async function action(op,input) {
    if (op === "status" || op === "start") return status(op === "start");
    if (busy) throw new Error("A subscription action is in progress.");
    busy = true;
    try {
      if (op === "code") {
        const attempt = {email:input,key:"sr_"+randomBytes(32).toString("hex")};
        const result = await request("account/code",attempt,{email:input});
        pending = attempt;
        return result;
      }
      if (op === "verify") {
        if (!pending) throw new Error("Request a new email code.");
        const result = await request("account/verify",pending,{email:pending.email,code:input});
        save({key:result.token},accountFile);
        pending=undefined;
        return status();
      }
      const account=read(accountFile), license=read();
      if (op === "logout" && account) {
        await request("account/logout",account);
        fs.rmSync(accountFile,{force:true}); verifiedUntil=0;
        return status();
      }
      if (op === "restore") {
        const match = typeof input === "string" && pattern.exec(input.trim());
        if (!match) throw new Error("Enter the full recovery license.");
        const restored = {key:match[1],session:match[2]};
        const result = await request("license",restored);
        if (!result.active) throw new Error("This subscription is inactive.");
        save(restored);
        fs.rmSync(accountFile,{force:true});
      } else if (op === "buy" && account) {
        const result=await request("account/buy",account);
        if (result.url) await openStripe(result.url,"checkout.stripe.com");
        return result;
      } else if (op === "portal" && (account || license?.session)) {
        const result=await request(account ? "account/portal":"portal",account || license);
        await openStripe(result.url,"billing.stripe.com");
      } else if (op === "copy" && !account && license?.session) {
        clipboard.writeText(license.key+"."+license.session);
      } else throw new Error("Sign in to Shiproom first.");
      return status();
    } finally { busy=false; }
  }
  return {action, reportOpen, async apple(route,fields={}){const account=read(accountFile);if(!account)throw Error("Sign in to Shiproom first.");return request("account/"+route,account,fields);}, async teamAllowed() {
    return verifiedUntil > performance.now() || (await status(true)).active;
  }};
}
module.exports = { subscription };
