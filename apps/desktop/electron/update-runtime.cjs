const { autoUpdater } = require("electron-updater");
const {controller}=require("./updates.cjs");
const fs=require("node:fs"),path=require("node:path");
module.exports = ({app,notify,prepare})=>{
  const root="https://www.shiproom.si/updates/"+process.platform+"-"+process.arch;
  const file=path.join(app.getPath("userData"),"release-policy.json");
  autoUpdater.disableDifferentialDownload=true;
  // On macOS the ZIP download finishes before Squirrel has validated and staged the app.
  const download=autoUpdater.downloadUpdate.bind(autoUpdater);
  if(process.platform==="darwin") autoUpdater.downloadUpdate=async()=>{
    const native=require("electron").autoUpdater;
    let ready,failed,timer;
    const staged=new Promise((resolve,reject)=>{
      ready=resolve;failed=reject;native.once("update-downloaded",ready);native.once("error",failed);
      timer=setTimeout(()=>reject(Error("Timed out staging update")),15*60*1000);
    });
    try { const [files]=await Promise.all([download(),staged]);return files; }
    finally{clearTimeout(timer);native.off("update-downloaded",ready);native.off("error",failed);}
  };
  return controller({installed:app.getVersion(),root,driver:autoUpdater,notify,prepare,
    read:()=>JSON.parse(fs.readFileSync(file,"utf8")),
    save:p=>{fs.writeFileSync(file+".tmp",JSON.stringify(p),{mode:0o600});fs.renameSync(file+".tmp",file);},
    async fetchPolicy(url){const r=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
      if(!r.ok) throw Error("Unavailable");return r.json();}
  });
};
