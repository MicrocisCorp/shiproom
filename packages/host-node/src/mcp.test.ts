import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { nodeToolServer } from "./mcp";

const tools = [{ name: "report_review", description: "Report your review.", inputSchema: { type: "object", properties: {} } }];
const servers: ReturnType<typeof nodeToolServer>[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((s) => s.stop())); });

function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: unknown }> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ host: u.hostname, port: u.port, path: u.pathname, method: headers.method ?? "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
}

describe("the tool server", () => {
  it("speaks the messages both vendors' tools use, and hands each call to its session", async () => {
    const server = nodeToolServer();
    servers.push(server);
    const calls: [string, unknown][] = [];
    const { url } = await server.open(tools, async (name, input) => { calls.push([name, input]); return { text: "Received." }; });
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[A-Za-z0-9_-]{43}$/);

    expect(await post(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code" } } }))
      .toEqual({ status: 200, json: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "shiproom", title: "Shiproom", version: "1.0.0" } } } });
    expect(await post(url, { jsonrpc: "2.0", method: "notifications/initialized" })).toEqual({ status: 202, json: null });
    expect(await post(url, { jsonrpc: "2.0", id: 2, method: "tools/list" })).toEqual({ status: 200, json: { jsonrpc: "2.0", id: 2, result: { tools } } });
    expect(await post(url, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "report_review", arguments: { checks: [] } } }))
      .toEqual({ status: 200, json: { jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: "Received." }] } } });
    expect(calls).toEqual([["report_review", { checks: [] }]]);
    expect(await post(url, { jsonrpc: "2.0", id: 4, method: "server/discover" })).toMatchObject({ status: 200, json: { id: 4, error: { code: -32601 } } });
  });

  it("answers a refusal as a result the agent reads, and a failure without its details", async () => {
    const server = nodeToolServer({ onError: () => {} });
    servers.push(server);
    const wrong = await server.open(tools, async () => ({ text: "input.checks needs at least 1 item.", error: true }));
    expect((await post(wrong.url, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "report_review", arguments: {} } })).json)
      .toMatchObject({ result: { content: [{ type: "text", text: "input.checks needs at least 1 item." }], isError: true } });
    const broken = await server.open(tools, async () => { throw new Error("disk full at /secret/path"); });
    const r = (await post(broken.url, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "report_review", arguments: {} } })).json as { result: { content: { text: string }[] } };
    expect(r.result.content[0].text).not.toContain("/secret/path");
  });

  it("refuses web pages, other host names, unknown or closed addresses and anything but JSON", async () => {
    const server = nodeToolServer();
    servers.push(server);
    const { url, close } = await server.open(tools, async () => ({ text: "ok" }));
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    expect((await post(url, ping)).status).toBe(200);
    expect((await post(url, ping, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(url, ping, { host: "evil.example" })).status).toBe(403);
    expect((await post(url.replace(/[^/]+$/, "A".repeat(43)), ping)).status).toBe(404);
    expect((await post(url, ping, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post(url, "", { method: "GET" })).status).toBe(405);
    expect((await post(url, "x".repeat(1024 * 1024 + 1))).status).toBe(413);
    expect((await post(url, [ping])).status).toBe(400);
    close();
    expect((await post(url, ping)).status).toBe(404);
  });
});
