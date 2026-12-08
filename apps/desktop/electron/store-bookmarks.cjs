const fs=require("node:fs");
function bookmarks(app,file) {
 const active=new Map(); let saved={};
 try{saved=JSON.parse(fs.readFileSync(file,"utf8"));}catch(e){if(e.code!=="ENOENT")console.warn("Could not read project bookmarks");}
 function start(path,data){if(!active.has(path))active.set(path,app.startAccessingSecurityScopedResource(data));}
 for(const [path,data] of Object.entries(saved)){try{start(path,data);}catch{delete saved[path];}}
 return { add(path,data){if(!data)throw Error("Project access was not granted.");start(path,data);saved[path]=data;fs.writeFileSync(file+".tmp",JSON.stringify(saved),{mode:0o600});fs.renameSync(file+".tmp",file);},
 close(){for(const stop of active.values())stop();active.clear();}};
}
module.exports={bookmarks};
