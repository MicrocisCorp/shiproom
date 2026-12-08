// The adapter for Claude Code: Anthropic's own program, as the owner installed and signed in to it. Shiproom
// starts it, writes to it and reads what it prints. It shows no sign-in of its own, keeps no token and
// changes nothing about the program (docs/adr/0004).
//
// One session is one `claude` process that stays open between turns, driven through its streamed JSON input
// and output. What the member may do is set where the process starts, as Claude Code's own permission mode, so
// nothing said inside the session can widen it. Where Claude Code would ask, it asks Shiproom over the same
// stream, and the owner answers in the app.
import type { Child, Processes } from "@shiproom/host-port";
import type { AgentEvent, Model, Provider, SessionSpec } from "@shiproom/protocol";
import type { AgentProvider, AgentSession, Capability } from "@shiproom/provider-port";
import { translator } from "./translate";

import { effortLabel, effortOption } from "../effort";

const NAME = "Claude Code";
const CLI = "claude";

// Retain the stored IDs of choices from Shiproom's original picker.
const legacyIds: Record<string, string> = { opus: "opus-5.5", sonnet: "sonnet-5.5", haiku: "haiku-5.5", "claude-fable-5-2": "fable-5.2" };
type ClaudeModel = Model & { option: string };
const DEFAULT_EFFORT = "Default";
const ownDefault: ClaudeModel = { id: "claude-default", option: "default", provider: "claude", name: "Claude Code default", note: "", reasoning: [DEFAULT_EFFORT], defaultReasoning: DEFAULT_EFFORT };

function catalogFrom(output: string): ClaudeModel[] {
  for (const line of output.split("\n")) {
    let message;
    try { message = JSON.parse(line); } catch { continue; }
    const reply = message?.response;
    if (message?.type !== "control_response" || reply?.request_id !== "catalog" || reply.subtype !== "success" || !Array.isArray(reply.response?.models)) continue;
    const models: ClaudeModel[] = [];
    for (const item of reply.response.models) {
      const option = item?.value;
      if (typeof option !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:[\]-]*$/.test(option)) continue;
      const id = option === "default" ? ownDefault.id : Object.hasOwn(legacyIds, option) ? legacyIds[option] : option;
      if (models.some(model => model.id === id)) continue;
      const levels: unknown[] = Array.isArray(item.supportedEffortLevels) ? item.supportedEffortLevels : [];
      models.push({
        id, option, provider: "claude", name: typeof item.displayName === "string" ? item.displayName : option,
        ...(item.supportsFastMode === true && { supportsFastMode: true }),
        note: typeof item.description === "string" ? item.description : "",
        reasoning: [DEFAULT_EFFORT, ...levels.map(effortLabel).filter((level): level is string => !!level)], defaultReasoning: DEFAULT_EFFORT,
      });
    }
    return models;
  }
  return [];
}
const CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>(["resume", "interrupt", "cost", "usage-window", "permission-requests"]);
const READING_TOOLS = "Read,Glob,Grep,AskUserQuestion";
// Claude Code asks over the stream it is driven through, and Shiproom answers there.
const ASK_HERE = ["--permission-prompts", "host", "--permission-prompt-tool", "stdio"];
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const SERVER = "shiproom"; // the name Shiproom's tools are offered under

/** The options a session is started with. Exported so a test can read exactly what would be run. */
export function optionsFor(spec: SessionSpec, models: ClaudeModel[] = [ownDefault]): string[] {
  const model = models.find((m) => m.id === spec.model);
  const args = [
    "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--name", `Shiproom: ${spec.title}`,
    "--append-system-prompt", spec.instructions,
  ];
  // Writers inherit user settings. Readers use the restricted CLI and explicit tools.
  switch (spec.permission) {
    case "ask": // edits in the project are free; anything else is asked of the owner
      args.push("--setting-sources", "user", "--permission-mode", "acceptEdits", ...ASK_HERE);
      break;
    case "auto": // Claude Code's own judge decides what needs asking
      args.push("--setting-sources", "user", "--permission-mode", "auto", ...ASK_HERE);
      break;
    case "full":
      args.push("--setting-sources", "user", "--dangerously-skip-permissions", ...ASK_HERE);
      break;
    default: // reading and talking: the reading tools only, and anything that would ask is refused
      args.push("--tools", READING_TOOLS, "--permission-mode", "manual", ...ASK_HERE, "--strict-mcp-config", "--restricted");
  }
  // Register the coordinator alongside the provider's tools for this session.
  if (spec.tools?.names.length) {
    args.push("--mcp-config", JSON.stringify({ mcpServers: { [SERVER]: { type: "http", url: spec.tools.url } } }));
    args.push("--allowedTools", spec.tools.names.map((n) => `mcp__${SERVER}__${n}`).join(","));
  }
  if (model && model.option !== "default") args.push("--model", model.option);
  if (spec.speed && model?.supportsFastMode) args.push("--settings", JSON.stringify({ fastMode: spec.speed === "fast" }));
  if (model && spec.effort && spec.effort !== DEFAULT_EFFORT && model.reasoning.includes(spec.effort)) args.push("--effort", effortOption(spec.effort));
  // An id from the log is untrusted (record 0007): only one shaped like an id is passed, so it is never read as an option.
  if (spec.resume && SESSION_ID.test(spec.resume)) args.push("--resume", spec.resume);
  return args;
}

const titled = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// The vendor's own installer and setup page (code.claude.com/docs/en/setup). Shiproom shows them; it never runs them.
const INSTALL = "curl -fsSL https://claude.ai/install.sh | bash";
const HELP = "https://code.claude.com/docs/en/setup";
// "max_20x" is said "Max 20x"; a tier the tool does not name falls back to the plan's own name.
const planName = (tier: unknown, type: unknown) =>
  typeof tier === "string" && /^[a-z]+(_\d+x)?$/.test(tier) ? tier.split("_").map(titled).join(" ") : titled(typeof type === "string" ? type : "");

export function claudeCode(processes: Processes): AgentProvider {
  let models = [ownDefault];
  let path: string | null = null;

  async function detect(): Promise<Provider> {
    const base = { id: "claude" as const, name: NAME, cli: CLI, version: "", account: "", plan: "", signedIn: false, usage: null, windowResets: "", help: HELP };
    path = await processes.locate(CLI);
    if (!path) return { ...base, status: "missing", fix: INSTALL };
    const version = (await processes.run(path, ["--version"], { timeoutMs: 10_000 })).out.trim().split(/\s+/)[0] ?? "";
    // Prints who is signed in, as JSON, and starts no model. It ends with 1 when nobody is.
    const auth = await processes.run(path, ["auth", "status"], { timeoutMs: 15_000 });
    let who: Record<string, unknown> = {};
    try { const parsed: unknown = JSON.parse(auth.out); if (parsed && typeof parsed === "object") who = parsed as Record<string, unknown>; } catch { /* an older version printed text: the exit code still says */ }
    const signedIn = who.loggedIn === true || (who.loggedIn === undefined && auth.code === 0);
    if (!signedIn) return { ...base, version, status: "signed-out", fix: `${CLI} auth login` };
    const catalog = await processes.run(path, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--restricted", "--no-session-persistence"], {
      input: JSON.stringify({ type: "control_request", request_id: "catalog", request: { subtype: "initialize" } }) + "\n",
      timeoutMs: 10_000,
    });
    const listed = catalog.code === 0 ? catalogFrom(catalog.out) : [];
    models = listed.length ? listed : [ownDefault];
    const subscription = who.authMethod === "claude.ai";
    return {
      ...base, version, signedIn: true, status: "ready",
      account: subscription ? "Subscription" : "API key",
      plan: subscription ? planName(who.planTier, who.subscriptionType) : "",
      displayName: typeof who.displayName === "string" ? who.displayName.trim() : undefined,
      organization: typeof who.orgName === "string" ? who.orgName.trim() : undefined,
      who: typeof who.email === "string" && who.email.length < 200 ? who.email : undefined,
      switchAccount: subscription ? [`${CLI} auth logout`, `${CLI} auth login`] : undefined,
    };
  }

  function start(spec: SessionSpec, report: (event: AgentEvent) => void): AgentSession {
    const read = translator(spec.folder, spec.permission === "read");
    let child: Child | null = null;
    let over = false; // closed has been reported: nothing follows it
    let closing = false; // the engine asked for the end
    let turns = 0; // messages sent that have not been answered yet

    const end = (clean: boolean, why?: string) => { if (over) return; over = true; child = null; report({ type: "closed", clean, why }); };

    function open(): Child | null {
      if (child || over) return child;
      if (!path) { end(false, `${NAME} isn't installed.`); return null; }
      child = processes.spawn(path, optionsFor(spec, models), {
        cwd: spec.folder,
        ...(spec.codeMode && { env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: spec.codeMode === "on" ? "1" : "0" } }),
        onLine(line) {
          if (over) return;
          for (const event of read.read(line)) {
            if (event.type === "turn-finished" || event.type === "turn-failed") turns = Math.max(0, turns - 1);
            report(event);
          }
          for (const reply of read.replies()) child?.write(reply);
        },
        onExit(code, why) {
          if (closing) end(true);
          else end(false, why || (code === null ? `${NAME} could not be started.` : `${NAME} stopped by itself (exit ${code}).`));
        },
      });
      return child;
    }

    return {
      send(text) {
        const c = open();
        if (!c) return;
        turns++;
        c.write(JSON.stringify({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null }));
      },
      interrupt() {
        if (!child || turns === 0) return;
        read.interrupting();
        child.write(JSON.stringify({ type: "control_request", request_id: `stop-${Date.now().toString(36)}`, request: { subtype: "interrupt" } }));
      },
      answer(request, allow, why, remember, answers) {
        const asked = read.asked(request);
        if (!asked || !child || over) return;
        // To remember, the rule Claude Code suggests is kept for this session only, never written to a settings file.
        const rules = remember ? asked.suggestions.map((s) => ({ ...s, destination: "session" })) : [];
        const fields = asked.input.questions;
        const updatedInput = answers && Array.isArray(fields)
          ? { ...asked.input, answers: Object.fromEntries(fields.map((q, i) => [q.question, answers[i].join(", ")])) }
          : asked.input;
        const response = allow
          ? { behavior: "allow", updatedInput, ...(rules.length ? { updatedPermissions: rules } : {}) }
          : { behavior: "deny", message: why ?? "The owner said no." };
        child.write(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: request, response } }));
      },
      close() {
        if (over) return;
        closing = true;
        if (!child) return end(true);
        // With nothing running it finishes by itself and keeps its conversation; mid-turn it is stopped.
        if (turns === 0) child.end(); else child.kill();
      },
    };
  }

  return { id: "claude", get models() { return models; }, has: (c) => CAPABILITIES.has(c), detect, start };
}
