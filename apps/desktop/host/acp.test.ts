import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { nodeProcesses } from "@shiproom/host-node";
import { availableChoice, type AgentEvent } from "@shiproom/protocol";
import { acpProvider } from "./acp";

// The fixture is an independent CLI process. It reports an account model, streams an answer,
// and can demand login or fail a handshake without contacting any vendor.
const program = `#!/usr/bin/env node
const rl = require("node:readline").createInterface({ input: process.stdin });
const send = message => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
let promptId, model = "current", speed = process.argv.includes("fast-default") ? "fast" : "standard";
rl.on("line", line => {
  const { id, method, params, result } = JSON.parse(line);
  if (id === "approval" && result) {
    send({ method:"session/update", params:{sessionId:"one",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:result.outcome.optionId}}} });
    send({ id:promptId, result:{stopReason:"end_turn"} });
    return;
  }
  if(method==="session/set_config_option"){
    if(params.configId==="model")model=params.value;
    if(params.configId==="speed")speed=params.value;
  }
  const configOptions = [{ type: "select", category: "model", id: "model", name: "Model",
    currentValue: model, options: [{ value: "current", name: "Account model" },{ value: "turbo", name: "Turbo model" }] }];
  if(model==="turbo")configOptions.push(
    {type:"select",id:"speed",category:"other",name:"Speed",currentValue:speed,options:[{value:"standard",name:"Standard"},{value:"fast",name:"Fast"}]});
  if(method==="session/set_config_option"){send({id,result:{configOptions}});}
  if (method === "initialize") send({ id, result: { protocolVersion: 1, agentCapabilities: {mcpCapabilities:{http:true}}, authMethods: [] } });
  if (method === "session/new") {
    if (process.argv.includes("login")) return send({ id, error: { code: -32000, message: "Authentication required" } });
    send({ id, result: { sessionId: "one", configOptions } });
  }
  if (method === "session/prompt") {
    if (params.prompt[0].text.includes("Ask permission")) {
      promptId = id;
      send({id:"approval",method:"session/request_permission",params:{sessionId:"one",toolCall:{toolCallId:"tool",title:"Run mcp_shiproom_report_review",name:params.prompt[0].text === "Ask permission for report" ? "mcp_shiproom_report_review" : "browser"},options:[{kind:"allow_once",optionId:"vendor-42",name:"Allow this site"},{kind:"reject_once",optionId:"vendor-27",name:"Decline"}]}});
      return;
    }
    send({ method: "session/update", params: {sessionId:"one",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:"Checked at "+speed+" speed."}}} });
    send({ id, result: {stopReason:"end_turn"} });
  }
});
`;
it("discovers a user-added CLI, distinguishes missing and signed-out, and runs a real subprocess", async () => {
  const folder = await mkdtemp(join(tmpdir(), "shiproom-provider-"));
  try {
    const env = { ...process.env, PATH: folder + ":" + process.env.PATH };
    const profile = { id: "acp-example", command: "sample-acp", args: [] as string[], name: "Example" };
    const provider = acpProvider(profile, nodeProcesses(env), folder, env);
    expect((await provider.detect()).status).toBe("missing");
    await writeFile(join(folder, profile.command), program, { mode: 0o700 });
    profile.args.push("login");
    expect((await provider.detect()).status).toBe("signed-out");
    profile.args = [];
    const ready = await provider.detect();
    expect(ready.status).toBe("ready");
    expect(provider.models.map(m => m.name)).toContain("Account model");
    const wanted = {provider:"claude", model:"opus", reasoning:""};
    expect(availableChoice(wanted, [ready], provider.models).provider).toBe(profile.id);
    const other = { ...ready, id:"codex" };
    const codexModel = { ...provider.models[0], provider:"codex", id:"codex-model" };
    expect(availableChoice(wanted, [other], [codexModel]).model).toBe("codex-model");
    expect(provider.models[0].supportsFastMode).toBe(false);
    const turbo = provider.models.find(m => m.name === "Turbo model")!;
    expect(turbo.supportsFastMode).toBe("session");
    const chosen = {provider: profile.id, model: turbo.id, reasoning:""};
    expect(availableChoice(chosen, [other,ready], [codexModel,...provider.models])).toEqual(chosen);
    const events: AgentEvent[] = [];
    const session = provider.start({ title:"Reviewer", instructions:"Review the task", folder, model:chosen.model, speed:"fast",
      tools: { url: "http://127.0.0.1:1234", names: ["report_review"] }, permission: process.platform === "darwin" ? "read" : "full" }, e => events.push(e));
    try {
      session.send("Check the file.");
      await expect.poll(() => events.map(e => e.type), { timeout: 5000 }).toContain("turn-finished");
      expect(events).toContainEqual({type:"said",message:"one-1",text:"Checked at fast speed."});
      session.send("Ask permission");
      await expect.poll(() => events.some(e => e.type === "permission-asked")).toBe(true);
      const request = events.find(e => e.type === "permission-asked")!;
      expect(request.questions?.[0].options.map(o => o.label)).toEqual(["Allow this site", "Decline"]);
      session.answer(request.request, true, undefined, false, [["Decline"]]);
      await expect.poll(() => events.some(e => e.type === "said" && e.text === "vendor-27")).toBe(true);
      session.send("Ask permission for report");
      await expect.poll(() => events.some(e => e.type === "said" && e.text === "vendor-42")).toBe(true);
      expect(events.filter(e => e.type === "permission-asked")).toHaveLength(1);
    } finally { session.close(); }
    profile.args = ["fast-default"];
    for (const requested of ["standard", undefined] as const) {
      const replies: AgentEvent[] = [];
      const next = provider.start({ title: "Reviewer", instructions: "Review the task", folder,
        model: chosen.model, speed: requested, permission: "full" }, event => replies.push(event));
      try {
        next.send("Check the file.");
        await expect.poll(() => replies.some(e => e.type === "turn-finished")).toBe(true);
        expect(replies).toContainEqual({ type: "said", message: "one-1", text: `Checked at ${requested ?? "fast"} speed.` });
      } finally { next.close(); }
    }
  } finally { await rm(folder, { recursive:true, force:true }); }
});
