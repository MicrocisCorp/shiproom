// Release policy and installer metadata have different lifetimes. Only the policy is mutable.
const valid = value => typeof value === "string" && /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(value);
function compare(a,b) {
  if (!valid(a) || !valid(b)) throw Error("Invalid release version");
  const right=b.split(".").map(Number);
  return a.split(".").map(Number).map((n,i)=>n-right[i]).find(Boolean) || 0;
}
function policy(p) {
  if (!p || !valid(p.latest) || !valid(p.minimum) || compare(p.minimum,p.latest)>0 || typeof p.reason!=="string" || p.reason.length>240) throw Error("Invalid release policy");
  return {latest:p.latest,minimum:p.minimum,reason:p.reason};
}
function controller({installed,root,read,save,fetchPolicy,driver,notify,prepare}) {
  let plan, checking, loading, staged, restarting=false, percent=0, issue="";
  try {plan=policy(read());} catch {}
  const state=()=>({installed,latest:plan?.latest || installed,required:!!plan && compare(installed,plan.minimum)<0,
    reason:plan?.reason || "", phase:restarting?"restarting":loading?"downloading":staged && staged===plan?.latest?"ready":plan && compare(installed,plan.latest)<0?"available":"current",percent,issue});
  const emit=()=>notify(state());
  driver.autoDownload=false;
  driver.autoInstallOnAppQuit=true;
  driver.allowDowngrade=false;
  driver.on("error",()=>{issue="The update could not be installed. Retry or download Shiproom from the website.";restarting=false;emit();});
  driver.on("download-progress",p=>{percent=Math.max(0,Math.min(100,Math.round(p.percent||0)));emit();});
  function check() {
    if (checking) return checking;
    if (loading || restarting) return Promise.resolve(state());
    checking=(async()=>{
      try {const next=policy(await fetchPolicy(root+"/policy.json"));plan=next;save(next);issue="";}
      catch {issue="Couldn’t check for updates. Check your connection and retry.";}
      emit();return state();
    })().finally(()=>{checking=undefined;});
    return checking;
  }
  async function download() {
    if (loading) return loading;
    if (checking) await checking;
    if (state().phase!=="available") return state();
    const version=plan.latest;
    loading=Promise.resolve().then(async()=>{
      driver.setFeedURL({provider:"generic",url:root+"/"+version+"/",useMultipleRangeRequest:false});
      const result=await driver.checkForUpdates();
      if (!result?.isUpdateAvailable || result.updateInfo.version!==version) throw Error("Feed mismatch");
      await driver.downloadUpdate(); staged=version;
    }).catch(()=>{issue="Download failed. Check your connection and try again.";}).finally(()=>{loading=undefined;emit();});
    issue="";percent=0;emit();await loading;return state();
  }
  async function install() {
    if (state().phase!=="ready") return state();
    restarting=true;issue="";emit();
    try {if (!await prepare()) {restarting=false;emit();return state();} driver.quitAndInstall(false,true);}
    catch {restarting=false;issue="Couldn’t restart. Quit and reopen Shiproom to finish updating.";emit();}
    return state();
  }
  return {state,check,download,install};
}
module.exports={controller,policy,compare};
