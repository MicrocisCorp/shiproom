import { providerCompatibility } from "../compatibility";
import { describe, expect, it } from "vitest";
import type { Child, Processes, SpawnOptions } from "@shiproom/host-port";
import type { AgentEvent, SessionSpec } from "@shiproom/protocol";
import { claudeCode, optionsFor } from "./claude";
import { translator } from "./translate";

// Lines in the shapes Claude Code 2.1.336 prints, with nothing in them from a real session.
const FOLDER = "/Users/me/Code/notes";
const line = (o: unknown) => JSON.stringify(o);
const init = line({ type: "system", subtype: "init", session_id: "sess-1", model: "claude-opus-5-5", apiKeySource: "none", claude_code_version: "2.1.336", permissionMode: "default", tools: ["Read", "Glob", "Grep"] });
const delta = (index: number, text: string) => line({ type: "stream_event", event: { type: "content_block_delta", index, delta: { type: "text_delta", text } } });
const start = (id: string) => line({ type: "stream_event", event: { type: "message_start", message: { id } } });
const assistant = (id: string, block: unknown) => line({ type: "assistant", message: { id, role: "assistant", content: [block] } });
const result = (total: number, extra: object = {}) => line({ type: "result", subtype: "success", is_error: false, result: "", usage: { input_tokens: 12, output_tokens: 30, cache_read_input_tokens: 4000, cache_creation_input_tokens: 200 }, total_cost_usd: total, ...extra });

describe("Claude Code's output, as the common events", () => {
  it("says the session started once, though Claude Code says it before every turn", () => {
    const t = translator(FOLDER);
    expect(t.read(init)).toEqual([{ type: "started", session: "sess-1", model: "claude-opus-5-5", paidBy: "subscription", version: "2.1.336" }]);
    expect(t.read(init)).toEqual([]);
  });

  it("says who is charged, from where the key came from", () => {
    const paidBy = (apiKeySource: unknown) => (translator(FOLDER).read(line({ type: "system", subtype: "init", session_id: "s", model: "m", apiKeySource }))[0] as Extract<AgentEvent, { type: "started" }>).paidBy;
    expect(paidBy("none")).toBe("subscription");
    expect(paidBy("ANTHROPIC_API_KEY")).toBe("api-key");
    expect(paidBy(undefined)).toBe("unknown");
  });

  it("follows a message as it is written and when it is finished", () => {
    const t = translator(FOLDER);
    expect(t.read(start("msg-1"))).toEqual([]);
    expect(t.read(delta(0, "It is "))).toEqual([{ type: "writing", message: "msg-1", text: "It is " }]);
    expect(t.read(delta(0, "a notes app."))).toEqual([{ type: "writing", message: "msg-1", text: "It is a notes app." }]);
    expect(t.read(assistant("msg-1", { type: "text", text: "It is a notes app." }))).toEqual([{ type: "said", message: "msg-1", text: "It is a notes app." }]);
  });

  it("joins the parts of one message that arrive on separate lines", () => {
    const t = translator(FOLDER);
    t.read(assistant("msg-1", { type: "text", text: "Let me look." }));
    expect(t.read(assistant("msg-1", { type: "thinking", thinking: "…" }))).toEqual([]);
    expect(t.read(assistant("msg-1", { type: "text", text: "Found it." }))).toEqual([{ type: "said", message: "msg-1", text: "Let me look.\n\nFound it." }]);
  });

  it("says which file a tool reads, as the owner would name it, and how the call ended", () => {
    const t = translator(FOLDER);
    expect(t.read(assistant("msg-1", { type: "tool_use", id: "tu-1", name: "Read", input: { file_path: `${FOLDER}/src/app.ts` } }))).toEqual([{ type: "tool-started", call: "tu-1", tool: "Read", what: "src/app.ts" }]);
    expect(t.read(assistant("msg-1", { type: "tool_use", id: "tu-2", name: "Grep", input: { pattern: "TODO", path: FOLDER } }))).toEqual([{ type: "tool-started", call: "tu-2", tool: "Grep", what: "TODO" }]);
    expect(t.read(assistant("msg-1", { type: "tool_use", id: "tu-3", name: "LS", input: { path: FOLDER } }))).toEqual([{ type: "tool-started", call: "tu-3", tool: "LS", what: "the project" }]);
    expect(t.read(line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: "…" }, { type: "tool_result", tool_use_id: "tu-2", is_error: true, content: "…" }] } }))).toEqual([
      { type: "tool-finished", call: "tu-1", ok: true }, { type: "tool-finished", call: "tu-2", ok: false },
    ]);
  });

  it("reports a turn's own cost, though Claude Code reports the total so far", () => {
    const t = translator(FOLDER);
    expect(t.read(result(0.05))).toEqual([{ type: "turn-finished", usage: { input: 12, output: 30, cacheRead: 4000, cacheWrite: 200 }, costUsd: 0.05, interrupted: false }]);
    const second = t.read(result(0.125))[0] as Extract<AgentEvent, { type: "turn-finished" }>;
    expect(second.costUsd).toBeCloseTo(0.075);
  });

  it("tells a turn the owner stopped from one that failed", () => {
    const t = translator(FOLDER);
    expect(t.read(result(0, { is_error: true, subtype: "error_during_execution", result: "The usage limit was reached." }))).toEqual([{ type: "turn-failed", why: "The usage limit was reached." }]);
    t.interrupting();
    expect(t.read(result(0, { is_error: true, subtype: "error_during_execution" }))[0]).toMatchObject({ type: "turn-finished", interrupted: true });
    expect(t.read(result(0))[0]).toMatchObject({ type: "turn-finished", interrupted: false });
  });

  it("reports the usage window and a refused tool", () => {
    const t = translator(FOLDER);
    expect(t.read(line({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1_800_000_000, rateLimitType: "seven_day", unifiedWindows: { seven_day: { utilization: 0.31 } } } }))).toEqual([
      { type: "usage-window", used: 0.31, resetsAt: 1_800_000_000_000, limited: false },
    ]);
    expect(t.read(line({ type: "system", subtype: "permission_denied", tool_name: "Bash", message: "Not allowed in this session." }))).toEqual([{ type: "refused", tool: "Bash", why: "Not allowed in this session." }]);
  });

  it("passes on a permission Claude Code asks for, and keeps what is needed to answer it", () => {
    const t = translator(FOLDER);
    const ask = line({
      type: "control_request", request_id: "req-1",
      request: {
        subtype: "can_use_tool", tool_name: "Bash", input: { command: "npm test", description: "Run the tests" }, description: "Run the tests",
        permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test" }], behavior: "allow", destination: "localSettings" }, { type: "setMode", mode: "acceptEdits" }],
      },
    });
    expect(t.read(ask)).toEqual([{ type: "permission-asked", request: "req-1", tool: "Bash", what: "npm test", why: "Run the tests", canRemember: true }]);
    expect(t.replies()).toEqual([]);
    // Only a rule is kept to remember the answer by: a suggestion to change the session's mode is not offered.
    expect(t.asked("req-1")).toEqual({ input: { command: "npm test", description: "Run the tests" }, suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test" }], behavior: "allow", destination: "localSettings" }] });
    expect(t.asked("req-1")).toBeUndefined(); // answered once
    // What the owner is asked to approve is shown whole, every line of it.
    const long = line({ type: "control_request", request_id: "req-2", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: `echo ok\nrm -rf ${FOLDER}/build` } } });
    expect(t.read(long)[0]).toMatchObject({ what: `echo ok\nrm -rf ${FOLDER}/build` });
  });

  it("forgets what was asked when the turn ends or Claude Code takes it back, and refuses any other request", () => {
    const t = translator(FOLDER);
    const ask = (id: string) => line({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name: "WebFetch", input: { url: "https://example.com" } } });
    expect(t.read(ask("a"))[0]).toMatchObject({ what: "https://example.com", canRemember: false });
    t.read(result(0));
    expect(t.asked("a")).toBeUndefined();
    t.read(ask("b"));
    t.read(line({ type: "control_cancel_request", request_id: "b" }));
    expect(t.asked("b")).toBeUndefined();
    expect(t.read(line({ type: "control_request", request_id: "c", request: { subtype: "mcp_message" } }))).toMatchObject([{ type: "refused", tool: "mcp_message" }]);
    expect(t.replies().map((r) => JSON.parse(r))).toEqual([{ type: "control_response", response: { subtype: "error", request_id: "c", error: "Shiproom does not answer this request." } }]);
    expect(t.replies()).toEqual([]);
  });

  it("skips what it does not know, so a newer Claude Code does not break a session", () => {
    const t = translator(FOLDER);
    expect(t.read("Warning: something printed that is not JSON")).toEqual([]);
    expect(t.read(line({ type: "system", subtype: "post_turn_summary" }))).toEqual([]);
    expect(t.read(line({ type: "something_new", payload: 1 }))).toEqual([]);
    expect(t.read(line([1, 2, 3]))).toEqual([]);
    expect(t.read(line({ type: "assistant", message: "not an object" }))).toEqual([]);
  });
});

const spec: SessionSpec = { folder: FOLDER, title: "Project Lead", instructions: "Be brief.", model: "opus-5.5", permission: "read" };
const opus = { id: "opus-5.5", option: "opus", provider: "claude" as const, name: "Opus", note: "", reasoning: ["Max"], defaultReasoning: "" };
const after = (args: string[], option: string) => args[args.indexOf(option) + 1];

describe("how Claude Code is started", () => {
  it.each(["fast", "standard"] as const)("sets %s speed only for a model advertising Fast mode", speed => {
    const args = optionsFor({ ...spec, speed, effort: "Max" }, [{ ...opus, supportsFastMode: true }]);
    expect(JSON.parse(after(args, "--settings"))).toEqual({ fastMode: speed === "fast" });
    expect(after(args, "--effort")).toBe("max");
    expect(optionsFor({ ...spec, speed }, [opus])).not.toContain("--settings");
  });

  it("gives a member that only reads the reading tools and structured questions", () => {
    const args = optionsFor(spec, [opus]);
    expect(after(args, "--tools")).toBe("Read,Glob,Grep,AskUserQuestion");
    expect(args).toContain("--strict-mcp-config");
    expect(args).toContain("--restricted"); // the folder's own settings and hooks are not read
    expect(args.join(" ")).toContain("--permission-mode manual --permission-prompts host --permission-prompt-tool stdio");
    expect(args.join(" ")).not.toMatch(/dangerously|bypassPermissions/);
    expect(args.slice(args.indexOf("--model"), args.indexOf("--model") + 2)).toEqual(["--model", "opus"]);
    expect(args).not.toContain("--resume");
    expect(args).not.toContain("--effort");
  });

  it("carries a session on, and passes only a reasoning level the model has", () => {
    expect(optionsFor({ ...spec, resume: "sess-1", effort: "Max" }, [opus]).join(" ")).toContain("--effort max --resume sess-1");
    expect(optionsFor({ ...spec, model: "haiku-5.5", effort: "Max" })).not.toContain("--effort");
    expect(optionsFor({ ...spec, model: "not-a-model" })).not.toContain("--model");
    // An id that could be read as an option never reaches the command line.
    expect(optionsFor({ ...spec, resume: "--dangerously-skip-permissions" })).not.toContain("--resume");
    expect(optionsFor({ ...spec, resume: "a b" })).not.toContain("--resume");
  });

  it("lets a member that asks edit the project freely and ask the owner, here, before anything else", () => {
    const args = optionsFor({ ...spec, permission: "ask" });
    expect(args).not.toContain("--tools");
    expect(after(args, "--permission-mode")).toBe("acceptEdits");
    expect(args.join(" ")).toContain("--permission-prompts host --permission-prompt-tool stdio");
    expect(after(args, "--setting-sources")).toBe("user");
    expect(args).not.toContain("--strict-mcp-config");
    expect(args.join(" ")).not.toMatch(/dangerously/);
  });

  it("lets Claude Code's own judge decide what to ask when the owner chose that", () => {
    const args = optionsFor({ ...spec, permission: "auto" });
    expect(after(args, "--permission-mode")).toBe("auto");
    expect(args.join(" ")).toContain("--permission-prompt-tool stdio");
    expect(after(args, "--setting-sources")).toBe("user");
    expect(args).not.toContain("--strict-mcp-config");
  });

  it("skips every permission only at full access, and still reads no settings from the folder", () => {
    const args = optionsFor({ ...spec, permission: "full" });
    expect(args).toContain("--dangerously-skip-permissions");
    expect(after(args, "--setting-sources")).toBe("user");
    expect(args).not.toContain("--tools");
    expect(args).not.toContain("--restricted"); // Claude Code refuses to skip permissions when restricted
    expect(args).not.toContain("--strict-mcp-config");
    for (const level of ["read", "ask", "auto"] as const) expect(optionsFor({ ...spec, permission: level })).not.toContain("--dangerously-skip-permissions");
  });

  it("offers Shiproom's tools as the only server, allowed by name so even a reader calls them unasked", () => {
    const args = optionsFor({ ...spec, tools: { url: "http://127.0.0.1:4100/mcp/abc", names: ["report_review", "raise_decision"] } });
    expect(JSON.parse(after(args, "--mcp-config")!)).toEqual({ mcpServers: { shiproom: { type: "http", url: "http://127.0.0.1:4100/mcp/abc" } } });
    expect(after(args, "--allowedTools")).toBe("mcp__shiproom__report_review,mcp__shiproom__raise_decision");
    expect(args).toContain("--strict-mcp-config");
    expect(optionsFor(spec)).not.toContain("--mcp-config");
    // A call to one of them is named as Shiproom, not by the server's internal name.
    const read = translator(FOLDER);
    const events = read.read(JSON.stringify({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "mcp__shiproom__report_review", input: { checks: [] } }] } }));
    expect(events).toEqual([{ type: "tool-started", call: "t1", tool: "Shiproom", what: "report_review" }]);
  });
});

// A machine with a `claude` that prints what the test hands it.
function machine(given: { installed?: boolean; auth?: { code: number; out: string } } = {}) {
  const spawned: { command: string; args: string[]; options: SpawnOptions; written: string[]; ended: boolean; killed: boolean }[] = [];
  const processes: Processes = {
    locate: async () => (given.installed === false ? null : "/opt/bin/claude"),
    run: async (_command, args) => ({ err: "", ...(args[0] === "--version" ? { code: 0, out: "2.1.336 (Claude Code)\n" } : given.auth ?? { code: 0, out: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max" }) }) }),
    spawn(command, args, options) {
      const record = { command, args, options, written: [] as string[], ended: false, killed: false };
      spawned.push(record);
      const child: Child = { write: (l) => { record.written.push(l); }, end: () => { record.ended = true; options.onExit(0); }, kill: () => { record.killed = true; options.onExit(null); } };
      return child;
    },
  };
  return { processes, spawned };
}

describe("the Claude Code adapter", () => {
  it("reports what is installed and who is signed in, without starting a model", async () => {
    expect(await claudeCode(machine().processes).detect()).toMatchObject({ id: "claude", name: "Claude Code", version: "2.1.336", status: "ready", signedIn: true, account: "Subscription", plan: "Max" });
    expect(await claudeCode(machine({ installed: false }).processes).detect()).toMatchObject({ status: "missing", signedIn: false, fix: "curl -fsSL https://claude.ai/install.sh | bash", help: "https://code.claude.com/docs/en/setup" });
    expect(await claudeCode(machine({ auth: { code: 1, out: JSON.stringify({ loggedIn: false }) } }).processes).detect()).toMatchObject({ status: "signed-out", fix: "claude auth login" });
    expect(await claudeCode(machine({ auth: { code: 0, out: JSON.stringify({ loggedIn: true, authMethod: "api_key" }) } }).processes).detect()).toMatchObject({ status: "ready", account: "API key", plan: "" });
    // Who is signed in, and the plan's exact tier, so the owner can tell one account from another.
    const tiered = await claudeCode(machine({ auth: { code: 0, out: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max", planTier: "max_20x", email: "owner@example.com" }) } }).processes).detect();
    expect(tiered).toMatchObject({ plan: "Max 20x", who: "owner@example.com", switchAccount: ["claude auth logout", "claude auth login"] });
    const odd = await claudeCode(machine({ auth: { code: 0, out: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro", planTier: "<b>", email: 7 }) } }).processes).detect();
    expect(odd).toMatchObject({ plan: "Pro" });
    expect(odd.who).toBeUndefined();
  });

  it("runs a newly advertised model and effort through the CLI", async () => {
    const { processes, spawned } = machine();
    const run = processes.run;
    processes.run = async (command, args, options) => {
      if (!args.includes("--no-session-persistence")) return run(command, args, options);
      expect(JSON.parse(options?.input ?? "")).toMatchObject({ request: { subtype: "initialize" } });
      return { code: 0, err: "", out: line({ type: "control_response", response: { request_id: "catalog", subtype: "success", response: { models: [
        { value: "new-model[1m]", displayName: "New model", supportedEffortLevels: ["xhigh", "future"] },
      ] } } }) };
    };
    const provider = claudeCode(processes);
    await provider.detect();
    expect(provider.models[0].reasoning).toEqual(["Default", "Extra high", "Future"]);
    provider.start({ ...spec, model: provider.models[0].id, effort: "Future", codeMode: "on" }, () => {}).send("Hello");
    expect(spawned[0].options.env).toEqual({ CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: "1" });
    expect(after(spawned[0].args, "--model")).toBe("new-model[1m]");
    expect(after(spawned[0].args, "--effort")).toBe("future");
  });

  it("starts the program at the first message, in the project's folder, and keeps it open between turns", async () => {
    const { processes, spawned } = machine();
    const provider = claudeCode(processes);
    await provider.detect();
    const events: AgentEvent[] = [];
    const session = provider.start(spec, (e) => events.push(e));
    expect(spawned).toHaveLength(0);
    session.send("Hello");
    expect(spawned[0]).toMatchObject({ command: "/opt/bin/claude", options: { cwd: FOLDER } });
    expect(JSON.parse(spawned[0].written[0])).toEqual({ type: "user", message: { role: "user", content: "Hello" }, parent_tool_use_id: null });
    spawned[0].options.onLine(init);
    spawned[0].options.onLine(result(0.01));
    session.send("Again");
    expect(spawned).toHaveLength(1);
    expect(events.map((e) => e.type)).toEqual(["started", "turn-finished"]);
  });

  it("stops a running turn through Claude Code's own request, and only when one is running", async () => {
    const { processes, spawned } = machine();
    const provider = claudeCode(processes);
    await provider.detect();
    const events: AgentEvent[] = [];
    const session = provider.start(spec, (e) => events.push(e));
    session.interrupt(); // nothing is running
    session.send("Hello");
    session.interrupt();
    expect(JSON.parse(spawned[0].written[1])).toMatchObject({ type: "control_request", request: { subtype: "interrupt" } });
    spawned[0].options.onLine(result(0, { is_error: true }));
    expect(events.at(-1)).toMatchObject({ type: "turn-finished", interrupted: true });
    session.interrupt();
    expect(spawned[0].written).toHaveLength(2);
  });

  it("lets the program finish by itself when it is closed at rest, and stops it in the middle of a turn", async () => {
    const a = machine(); const pa = claudeCode(a.processes); await pa.detect();
    const ea: AgentEvent[] = [];
    const resting = pa.start(spec, (e) => ea.push(e));
    resting.send("Hello");
    a.spawned[0].options.onLine(result(0.01));
    resting.close();
    expect(a.spawned[0]).toMatchObject({ ended: true, killed: false });
    expect(ea.at(-1)).toEqual({ type: "closed", clean: true, why: undefined });

    const b = machine(); const pb = claudeCode(b.processes); await pb.detect();
    const eb: AgentEvent[] = [];
    const busy = pb.start(spec, (e) => eb.push(e));
    busy.send("Hello");
    busy.close();
    expect(b.spawned[0]).toMatchObject({ ended: false, killed: true });
    expect(eb).toEqual([{ type: "closed", clean: true, why: undefined }]);
  });

  it("says why when the program stops by itself, and nothing after that", async () => {
    const { processes, spawned } = machine();
    const provider = claudeCode(processes);
    await provider.detect();
    const events: AgentEvent[] = [];
    const session = provider.start(spec, (e) => events.push(e));
    session.send("Hello");
    spawned[0].options.onExit(1, "No conversation found with session ID");
    spawned[0].options.onLine(init);
    session.send("Again");
    expect(events).toEqual([{ type: "closed", clean: false, why: "No conversation found with session ID" }]);
    expect(spawned).toHaveLength(1);
  });

  it("asks the owner what Claude Code asks, and writes back the answer, remembered for this session only", async () => {
    const { processes, spawned } = machine();
    const provider = claudeCode(processes);
    await provider.detect();
    const events: AgentEvent[] = [];
    const session = provider.start({ ...spec, permission: "ask" }, (e) => events.push(e));
    session.send("Run the tests");
    const ask = (id: string) => line({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "npm test" }, permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test" }], behavior: "allow", destination: "localSettings" }] } });
    spawned[0].options.onLine(ask("r1"));
    expect(events.at(-1)).toMatchObject({ type: "permission-asked", request: "r1", tool: "Bash", what: "npm test" });
    session.answer("r1", true, undefined, true);
    expect(JSON.parse(spawned[0].written.at(-1)!)).toEqual({
      type: "control_response",
      response: { subtype: "success", request_id: "r1", response: { behavior: "allow", updatedInput: { command: "npm test" }, updatedPermissions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test" }], behavior: "allow", destination: "session" }] } },
    });
    spawned[0].options.onLine(ask("r2"));
    session.answer("r2", false);
    expect(JSON.parse(spawned[0].written.at(-1)!).response.response).toEqual({ behavior: "deny", message: "The owner said no." });
    const written = spawned[0].written.length;
    session.answer("r2", true); // already answered
    session.answer("never-asked", true);
    expect(spawned[0].written).toHaveLength(written);
  });

  it("refuses a request it does not answer, at once, so the turn does not wait on it", async () => {
    const { processes, spawned } = machine();
    const provider = claudeCode(processes);
    await provider.detect();
    const session = provider.start(spec, () => {});
    session.send("Hello");
    spawned[0].options.onLine(line({ type: "control_request", request_id: "x", request: { subtype: "elicitation" } }));
    expect(JSON.parse(spawned[0].written.at(-1)!)).toMatchObject({ type: "control_response", response: { subtype: "error", request_id: "x" } });
  });
});

providerCompatibility({
  async startTurn() {
    const { processes, spawned } = machine();
    const provider = claudeCode(processes);
    await provider.detect();
    const events: AgentEvent[] = [];
    const agent = provider.start(spec, event => events.push(event));
    agent.send("Hello");
    const cli = spawned[0].options;
    cli.onLine(init);
    cli.onLine(start("partial"));
    return {
      events,
      writePartial: text => cli.onLine(delta(0, text)),
      cancel() {
        agent.interrupt();
        expect(JSON.parse(spawned[0].written.at(-1)!)).toMatchObject({ request: { subtype: "interrupt" } });
        cli.onLine(result(0, { is_error: true }));
      },
      disconnect: () => cli.onExit(1, "Disconnected"),
    };
  },
  async expireSignIn() {
    const host = machine();
    const provider = claudeCode(host.processes);
    expect((await provider.detect()).signedIn).toBe(true);
    host.processes.run = machine({ auth: { code: 1, out: '{"loggedIn":false}' } }).processes.run;
    return provider.detect();
  },
});
