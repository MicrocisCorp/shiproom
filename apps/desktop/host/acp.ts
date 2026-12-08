// ACP providers use their installed CLI and its cached login. Discovery starts no model turn.
import { client, ndJsonStream, PROTOCOL_VERSION, type ClientApp, type InitializeResponse, type NewSessionResponse, type RequestPermissionResponse, type SessionConfigOption } from "@agentclientprotocol/sdk";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { realpathSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import type { AgentProvider } from "@shiproom/provider-port";
import type { Model, Provider, SessionSpec } from "@shiproom/protocol";
import { NO_USAGE } from "@shiproom/protocol";
import type { Processes } from "@shiproom/host-port";

export interface CliProfile { id: string; name: string; command: string; args: string[]; installSource?: string }
export const googleCli: CliProfile = { id: "gemini", name: "Google Antigravity", command: "agy", args: ["acp", "--sandbox", "--process-per-session"] };
const option = (options: SessionConfigOption[] | null | undefined, category: string) =>
  options?.find((o): o is Extract<SessionConfigOption, { type: "select" }> => o.type === "select" && o.category === category);
const choices = (o: ReturnType<typeof option>) => o?.options.flatMap(v => "group" in v ? v.options : [v]) ?? [];
function speedOption(options: SessionConfigOption[] | null | undefined) {
  return options?.find((o): o is NonNullable<ReturnType<typeof option>> => o.type === "select" &&
    (o.id === "speed" || o.category === "speed") && choices(o).some(v => v.value === "fast"));
}
const timeout = () => ({ cancellationSignal: AbortSignal.timeout(15_000), stopWaitingOnCancel: true });
const cancelled: RequestPermissionResponse = { outcome: { outcome: "cancelled" } };

function connect(exe: string, profile: CliProfile, cwd: string, app: ClientApp, env: NodeJS.ProcessEnv, spec?: SessionSpec) {
  let args = [...profile.args];
  let command = exe;
  // ACP permission requests alone cannot make a review read-only: provider-local allow rules may bypass them.
  // macOS enforces the write boundary on the whole process tree. Allow each CLI its own session storage.
  let temp: string | undefined;
  if (spec && spec.permission !== "full") {
    if (process.platform !== "darwin") throw new Error("This ACP integration needs the macOS filesystem sandbox.");
    temp = realpathSync(mkdtempSync(join(tmpdir(), "shiproom-acp-")));
    const folder = realpathSync(cwd);
    const rules = ["(version 1)", "(allow default)", "(deny file-write*)", '(allow file-write* (subpath (param "TEMP")) (literal "/dev/null"))'];
    const params = ["-D", "TEMP=" + temp];
    if (profile.id === googleCli.id) {
      params.push("-D", "STATE=" + join(homedir(), ".gemini", "antigravity-cli"));
      rules.push('(allow file-write* (subpath (param "STATE")))');
    }
    params.push("-D", "WORK=" + folder);
    rules.push(spec.permission === "read" ? '(deny file-write* (subpath (param "WORK")))' : '(allow file-write* (subpath (param "WORK")))');
    command = "/usr/bin/sandbox-exec";
    args = [...params, "-p", rules.join("\n"), exe, ...args];
  }
  const proc = spawn(command, args, { cwd, env: temp ? { ...env, TMPDIR: temp } : env, stdio: ["pipe", "pipe", "pipe"] });
  proc.stderr.resume();
  proc.stdin.on("error", () => { /* connection closure rejects pending requests */ });
  const connection = app.connect(ndJsonStream(Writable.toWeb(proc.stdin), Readable.toWeb(proc.stdout) as ReadableStream<Uint8Array>));
  proc.once("error", error => connection.close(error));
  proc.once("close", () => { connection.close(); if (temp) rmSync(temp, { recursive: true, force: true }); });
  const close = () => { connection.close(); proc.kill(); };
  return { connection, close };
}

export function acpProvider(profile: CliProfile, machine: Processes, probeDir: string, env: NodeJS.ProcessEnv): AgentProvider {
  let path: string | null = null;
  let models: Model[] = [];
  const modelId = (raw: string) => profile.id + "/" + raw;
  const nativeDefault = modelId("@default");
  const init = { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: "shiproom", version: "0.1" } };
  function catalog(session: NewSessionResponse) {
    const model = option(session.configOptions, "model");
    const effort = option(session.configOptions, "thought_level");
    const reasoning = choices(effort).map(o => o.value);
    const defaultSpeed = !!speedOption(session.configOptions);
    const base = { provider: profile.id, reasoning, defaultReasoning: effort?.currentValue ?? "", note: "" };
    const activeSpeed = defaultSpeed || (reasoning.length > 1 ? "session" as const : false);
    return [{ ...base, supportsFastMode: activeSpeed, id: nativeDefault, name: profile.name + " default" }, ...choices(model).map(m => ({
      ...base, id: modelId(m.value), name: m.name, note: m.description ?? "",
      supportsFastMode: m.value === model?.currentValue ? activeSpeed : "session" as const,
    }))];
  }
  return {
    id: profile.id, get models() { return models; }, has: c => c === "interrupt" || c === "permission-requests",
    async detect() {
      const google = profile.id === googleCli.id;
      const base: Provider = { id: profile.id, name: profile.name, cli: profile.command, account: "", plan: "", signedIn: false, usage: null, windowResets: "", version: "", status: "missing", installSource: profile.installSource, help: google ? "https://antigravity.google/docs/install?tab=cli" : undefined };
      path = await machine.locate(profile.command);
      models = [];
      if (!path) return base;
      if (process.platform === "win32") return { ...base, status: "unavailable", problem: "Installed. Windows support for ACP project and reviewer permissions is still in development." };
      const peer = connect(path, profile, probeDir, client().onRequest("session/request_permission", () => cancelled), env);
      try {
        const hello = await peer.connection.agent.request<InitializeResponse>("initialize", init, timeout());
        if (hello.protocolVersion !== PROTOCOL_VERSION) throw new Error("The CLI needs to support ACP version 1.");
        base.version = hello.agentInfo?.version ?? "";
        const session = await peer.connection.agent.request("session/new", { cwd: probeDir, mcpServers: [] }, timeout());
        models = catalog(session);
        return { ...base, signedIn: true, status: "ready" };
      } catch (e) {
        if ((e as { code?: number }).code === -32000) return { ...base, status: "signed-out", fix: google ? "agy acp --login" : profile.command };
        return { ...base, status: "unavailable", problem: e instanceof Error ? e.message : String(e) };
      } finally { peer.close(); }
    },
    start(spec, report) {
      let peer: ReturnType<typeof connect> | undefined;
      let id = "", turn = 0, words = "", closed = false, cancelledTurn = false;
      const pending = new Map<string, (choice?: string) => void>();
      const cancelPending = () => { for (const answer of pending.values()) answer(); pending.clear(); };
      const end = (clean: boolean, why?: string) => {
        if (closed) return;
        closed = true;
        cancelPending(); peer?.close();
        report({ type: "closed", clean, why });
      };
      const app = client().onRequest("session/request_permission", ({ params, signal }) => {
        const key = randomUUID();
        if (closed || params.sessionId !== id) return cancelled;
        if (!params.options.length || signal.aborted) return cancelled;
        // The team already granted this session its review-reporting tool. Match the
        // CLI's programmatic name, never a display title or model-generated text.
        if (spec.tools?.names.includes("report_review") && params.toolCall.name === "mcp_shiproom_report_review") {
          const once = params.options.find(option => option.kind === "allow_once");
          if (once) return { outcome: { outcome: "selected" as const, optionId: once.optionId } };
        }
        const options = params.options.map(option => ({
          label: params.options.filter(o => o.name === option.name).length > 1 ? `${option.name} (${option.optionId})` : option.name,
          description: option.kind.replaceAll("_", " "), id: option.optionId,
        }));
        if (new Set(options.map(o => o.label)).size !== options.length) return cancelled;
        return new Promise<RequestPermissionResponse>(resolve => {
          const stop = () => {
            answer();
            report({ type: "request-expired", request: key });
          };
          const answer = (choice?: string) => {
            pending.delete(key);
            signal.removeEventListener("abort", stop);
            const option = options.find(o => o.label === choice);
            resolve(option ? { outcome: { outcome: "selected", optionId: option.id } } : cancelled);
          };
          pending.set(key, answer);
          signal.addEventListener("abort", stop, { once: true });
          const tool = params.toolCall.title || profile.name;
          report({ type: "permission-asked", request: key, tool, what: "",
            questions: [{ prompt: [tool, JSON.stringify(params.toolCall.rawInput, null, 2)].filter(Boolean).join("\n"),
              options: options.map(({ label, description }) => ({ label, description })), multiple: false, other: false, secret: false }] });
        });
      }).onNotification("session/update", ({ params }) => {
        if (closed || params.sessionId !== id) return;
        const u = params.update;
        if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
          words += u.content.text;
          report({ type: "writing", message: id + "-" + turn, text: words });
        }
        if (u.sessionUpdate === "tool_call") report({ type: "tool-started", call: u.toolCallId, tool: u.title, what: u.locations?.map(l => l.path).join(", ") ?? "" });
        if (u.sessionUpdate === "tool_call_update" && (u.status === "completed" || u.status === "failed")) report({ type: "tool-finished", call: u.toolCallId, ok: u.status === "completed" });
      });
      async function send(text: string) {
        const first = !peer;
        if (!peer) {
          if (!path) throw new Error(profile.name + " is unavailable.");
          peer = connect(path, profile, spec.folder, app, env, spec);
          const hello = await peer.connection.agent.request<InitializeResponse>("initialize", init, timeout());
          if (hello.protocolVersion !== PROTOCOL_VERSION) throw new Error("Unsupported ACP version.");
          if (spec.tools && !hello.agentCapabilities?.mcpCapabilities?.http) throw new Error(profile.name + " does not advertise HTTP MCP for team handoffs.");
          const session = await peer.connection.agent.request("session/new", { cwd: spec.folder, mcpServers: spec.tools ? [{ type: "http", name: "shiproom", url: spec.tools.url, headers: [] }] : [] }, timeout());
          id = session.sessionId;
          let config = session.configOptions;
          for (const category of ["model", "thought_level"]) {
            const selected = option(config, category);
            const value = category === "model" ? (spec.model === nativeDefault ? undefined : spec.model.slice(profile.id.length + 1)) : spec.effort;
            if (!value || value === selected?.currentValue) continue;
            if (!selected || !choices(selected).some(o => o.value === value)) throw new Error(profile.name + " no longer offers " + value);
            const updated = await peer.connection.agent.request("session/set_config_option", { sessionId: id, configId: selected.id, value }, timeout());
            config = updated.configOptions;
          }
          const speed = speedOption(config);
          if (speed && spec.speed && speed.currentValue !== spec.speed && choices(speed).some(o => o.value === spec.speed)) {
            await peer.connection.agent.request("session/set_config_option", { sessionId: id, configId: speed.id, value: spec.speed }, timeout());
          }
          report({ type: "started", session: id, model: option(config, "model")?.currentValue ?? spec.model, paidBy: "unknown", version: hello.agentInfo?.version });
        }
        if (closed || cancelledTurn) return;
        const response = await peer.connection.agent.request("session/prompt", { sessionId: id, prompt: [{ type: "text", text: first ? spec.instructions + "\n\n" + text : text }] });
        if (closed) return;
        if (words) report({ type: "said", message: id + "-" + turn, text: words });
        cancelPending();
        if (response.stopReason !== "end_turn" && response.stopReason !== "cancelled") report({ type: "turn-failed", why: profile.name + " ended the turn: " + response.stopReason });
        else report({ type: "turn-finished", usage: NO_USAGE, costUsd: null, interrupted: response.stopReason === "cancelled" });
      }
      return {
        send(text) { turn++; words = ""; cancelledTurn = false; void send(text).catch(e => end(false, e instanceof Error ? e.message : String(e))); },
        answer(request, allow, _why, _remember, answers) { pending.get(request)?.(allow ? answers?.[0]?.[0] : undefined); },
        interrupt() { cancelledTurn = true; cancelPending(); if (id) void peer?.connection.agent.notify("session/cancel", { sessionId: id }).catch(() => end(true)); else end(true); },
        close() { end(true); },
      };
    },
  };
}
