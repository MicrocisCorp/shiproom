import { expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import reporting from "../apps/desktop/electron/analytics.cjs";

it("recovers undelivered reports on relaunch with the original identity and no project content", async () => {
  const folder = mkdtempSync(join(tmpdir(), "shiproom-reports-"));
  const client = { captureImmediate: vi.fn(async () => { throw Error("offline"); }), captureExceptionImmediate: vi.fn() };
  const opts = { client, mode: "live", version: "test" };
  const first = reporting.analytics({}, folder, opts);
  try {
    first.saved({ type: "decision-raised", kind: "architecture", context: "private", impact: {} });
    first.error("renderer", { name: "TypeError", stack: "private\n    at /Users/private/dist/assets/index-abc.js:3:42" });
    await first.flush();
    expect(first.status().pending).toBe(2);
    const original = client.captureImmediate.mock.calls[0][0];
    await first.close();
    client.captureImmediate.mockResolvedValue(undefined);
    const resumed = reporting.analytics({}, folder, opts);
    await resumed.flush();
    expect(resumed.status().pending).toBe(0);
    expect(client.captureImmediate.mock.lastCall[0]).toEqual(original);
    expect(original.properties).toMatchObject({ mode: "live", kind: "architecture", interactive_impact: true });
    expect(JSON.stringify(original)).not.toContain("private");
    expect(client.captureExceptionImmediate.mock.calls[0][0].stack).toBe("TypeError: renderer\n    at app://shiproom/index-abc.js:3:42");
    await resumed.close();
  } finally { rmSync(folder, { recursive: true }); }
});

it("counts focused time between consecutive active samples and retains daily counters across restarts",async()=>{
 const folder=mkdtempSync(join(tmpdir(),"shiproom-activity-"));
 const client={captureImmediate:vi.fn(),captureExceptionImmediate:vi.fn()};
 const opts={client,mode:"live",version:"0.1.11"};
 const t=new Date().setUTCHours(12,0,0,0), a=reporting.analytics({},folder,opts);
 try{
  a.setRegion("US");a.beginSession();
  for(const [offset,focused] of [[0,true],[15,true],[30,false],[45,true],[3600,true],[3615,true]])a.sampleActivity(focused,t+offset*1000);
  a.error("renderer",new Error("private"));a.reportActivity();await a.flush();
  expect(a.activity()[0]).toMatchObject({seconds:30,errors:1});
  expect(client.captureImmediate.mock.lastCall[0].properties).toMatchObject({network_country:"US",active_seconds:30});
  a.endSession();await a.close();
  const b=reporting.analytics({},folder,opts);expect(b.activity()[0]).toMatchObject({seconds:30,errors:1});await b.close();
 }finally{rmSync(folder,{recursive:true,force:true});}
});
