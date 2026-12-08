// Use the embedded provider's browser sign-in. Do not start Terminal or read another app's credentials.
const {spawn}=require("node:child_process");
const {mkdirSync}=require("node:fs");
const {createInterface}=require("node:readline");
let pending;
function login({binary,home,open,recheck}){
 if(pending) return pending;
 mkdirSync(home,{recursive:true,mode:0o700});
 const child=spawn(binary,["app-server"],{cwd:home,env:{...process.env,CODEX_HOME:home,PATH:"/usr/bin:/bin"},stdio:["pipe","pipe","ignore"]});
 let started=false, resolve,reject;
 pending=new Promise((yes,no)=>{resolve=yes;reject=no});
 const stop=()=>{clearTimeout(timer);child.kill();pending=undefined;};
 const fail=()=>{if(!started)reject(Error("Could not start provider sign-in."));stop();};
 const timer=setTimeout(fail,300000); timer.unref();
 child.once("error",fail);child.stdin.on("error",fail);child.once("close",()=>{if(!started)reject(Error("Provider sign-in stopped."));clearTimeout(timer);pending=undefined;});
 const send=m=>child.stdin.write(JSON.stringify(m)+"\n");
 createInterface({input:child.stdout}).on("line",async line=>{
  try{
   const msg=JSON.parse(line);
   if(msg.error)return fail();
   if(msg.id===1){send({method:"initialized"});send({id:2,method:"account/login/start",params:{type:"chatgpt"}});}
   if(msg.id===2){const url=new URL(msg.result.authUrl);if(url.origin!=="https://auth.openai.com"||url.username||url.password)return fail();await open(url.href);started=true;resolve();}
   if(msg.method==="account/login/completed"){stop();recheck();}
  }catch{fail();}
 });
 send({id:1,method:"initialize",params:{clientInfo:{name:"shiproom",version:"1"}}});
 return pending;
}
module.exports={login};
