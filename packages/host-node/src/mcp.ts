// Shiproom's tools, served to the agents' sessions over the Model Context Protocol's streamable HTTP transport
// (record 0005). Only what both vendors' tools were checked against is offered (record 0008): initialize, the
// tool list, a tool call and ping, each answered as plain JSON. It listens on 127.0.0.1 only, and each
// session gets an address of its own with a random part nobody else knows; a request from a web page (it
// carries an Origin) or for another host name is refused, so no site the owner visits can reach it.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { ToolInfo, ToolResult, ToolServer } from "@shiproom/host-port";

const MAX_BODY = 1024 * 1024;
const VERSION = /^\d{4}-\d{2}-\d{2}$/;
const LATEST = "2025-06-18";

interface Endpoint { tools: ToolInfo[]; call: (name: string, input: unknown) => Promise<ToolResult> }

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    let size = 0;
    const parts: Buffer[] = [];
    // Too much is refused once it is known; the rest is read and dropped, so the refusal still reaches the sender.
    req.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BODY) { parts.length = 0; resolve(null); } else parts.push(c); });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", () => resolve(null));
  });
}

const send = (res: ServerResponse, status: number, body?: unknown) => {
  if (body === undefined) { res.writeHead(status).end(); return; }
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
};

export function nodeToolServer(options: { onError?: (what: string, error?: unknown) => void } = {}): ToolServer {
  const endpoints = new Map<string, Endpoint>();
  let server: Server | null = null;
  let listening: Promise<number> | null = null;

  async function handle(req: IncomingMessage, res: ServerResponse, port: number) {
    // Only the agents' tools, on this machine, by the address they were given.
    if (req.headers.origin !== undefined) return send(res, 403);
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403);
    const match = /^\/mcp\/([A-Za-z0-9_-]{43})$/.exec(req.url ?? "");
    const endpoint = match ? endpoints.get(match[1]) : undefined;
    if (!endpoint) return send(res, 404);
    if (req.method !== "POST") return send(res, 405); // no stream from the server: every answer comes with its request
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return send(res, 415);
    const body = await readBody(req);
    if (body === null) { res.setHeader("connection", "close"); return send(res, 413); }
    let msg: { id?: unknown; method?: unknown; params?: Record<string, unknown> };
    try { msg = JSON.parse(body); } catch { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not JSON." } }); }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "One message per request." } });
    const id = msg.id;
    if (id === undefined || id === null) return send(res, 202); // a notification, or an answer: nothing to say back
    const reply = (result: unknown) => send(res, 200, { jsonrpc: "2.0", id, result });
    const params = msg.params && typeof msg.params === "object" ? msg.params : {};
    switch (msg.method) {
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" && VERSION.test(params.protocolVersion) ? params.protocolVersion : LATEST;
        return reply({ protocolVersion: asked, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "shiproom", title: "Shiproom", version: "1.0.0" } });
      }
      case "ping": return reply({});
      case "tools/list": return reply({ tools: endpoint.tools });
      case "tools/call": {
        const name = typeof params.name === "string" ? params.name : "";
        if (!endpoints.has(match![1])) return reply({ content: [{ type: "text", text: "This session has ended." }], isError: true });
        const result = await endpoint.call(name, params.arguments ?? {}).catch((error): ToolResult => {
          options.onError?.(`The tool ${name} failed.`, error);
          return { text: "Shiproom could not do that just now. Say so in your answer; do not try again in this turn.", error: true };
        });
        return reply({ content: [{ type: "text", text: result.text }], ...(result.error ? { isError: true } : {}) });
      }
      default: return send(res, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: `Shiproom does not offer ${String(msg.method)}.` } });
    }
  }

  function start(): Promise<number> {
    listening ??= new Promise((resolve, reject) => {
      const s = createServer((req, res) => {
        const port = (s.address() as { port: number }).port;
        handle(req, res, port).catch((error) => { options.onError?.("A tool request could not be answered.", error); if (!res.headersSent) send(res, 500); });
      });
      s.on("error", reject);
      s.listen(0, "127.0.0.1", () => { server = s; resolve((s.address() as { port: number }).port); });
    });
    // A server that could not start is started afresh next time, not failed for good.
    const now = listening;
    now.catch(() => { if (listening === now) listening = null; });
    return now;
  }

  return {
    async open(tools, call) {
      const port = await start();
      const token = randomBytes(32).toString("base64url");
      endpoints.set(token, { tools, call });
      return { url: `http://127.0.0.1:${port}/mcp/${token}`, close: () => { endpoints.delete(token); } };
    },
    async stop() {
      endpoints.clear();
      const s = server;
      server = null; listening = null;
      if (s) await new Promise<void>((resolve) => { s.closeAllConnections(); s.close(() => resolve()); });
    },
  };
}
