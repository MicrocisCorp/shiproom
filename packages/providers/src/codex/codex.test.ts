import { providerCompatibility } from "../compatibility";
import { describe, expect, it } from "vitest";
import type { Child, Processes, SpawnOptions } from "@shiproom/host-port";
import type { AgentEvent, SessionSpec } from "@shiproom/protocol";
import { codex, modelsFrom, threadOptionsFor } from "./codex";
import { commandOf, trustedIn } from "./session";

// Messages in the shapes codex-cli 0.171.0's app server sends, with nothing in them from a real session.
const FOLDER = "/Users/me/Code/notes";
const line = (o: unknown) => JSON.stringify(o);

const CATALOG = JSON.stringify({ models: [
  { slug: "gpt-6.2-astra", display_name: "GPT-6.2-Astra", description: "Most capable.", service_tiers: [{ id: "priority" }], default_reasoning_level: "medium", supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }, { effort: "high" }, { effort: "xhigh" }, { effort: "max" }, { effort: "ultra" }], visibility: "list", priority: 2 },
  { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", description: "Fast.", default_reasoning_level: "low", supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }, { effort: "high" }], visibility: "list", priority: 1 },
  { slug: "codex-auto-review", display_name: "Review", visibility: "hide", priority: 3, supported_reasoning_levels: [] },
  { slug: "--sandbox", display_name: "Odd", visibility: "list", priority: 4, supported_reasoning_levels: [] },
] });

describe("the models Codex offers", () => {
  it("are the ones its own picker lists, in its order, with the reasoning levels each takes", () => {
    expect(modelsFrom(CATALOG)).toEqual([
      { id: "gpt-6.2-sol", name: "GPT-6.2-Sol", provider: "codex", note: "Fast.", reasoning: ["Low", "Medium", "High"], defaultReasoning: "Low" },
      { id: "gpt-6.2-astra", name: "GPT-6.2-Astra", provider: "codex", note: "Most capable.", supportsFastMode: true, reasoning: ["Low", "Medium", "High", "Extra high", "Max", "Ultra"], defaultReasoning: "Medium" },
    ]);
    expect(modelsFrom("not json")).toBeNull();
    expect(modelsFrom(JSON.stringify({ other: [] }))).toBeNull();
  });
});

const models = modelsFrom(CATALOG)!;
const spec: SessionSpec = { folder: FOLDER, title: "Project Lead", instructions: 'Be brief.\nSay "done".', model: "gpt-6.2-astra", effort: "Extra high", permission: "read" };

describe("what a Codex thread is started with", () => {
  it("maps each level to Codex's own sandbox and approval policy, and skips the sandbox only at full access", () => {
    expect(threadOptionsFor(spec, models)).toEqual({ sandbox: "read-only", approvalPolicy: "never", approvalsReviewer: "user", model: "gpt-6.2-astra", effort: "xhigh" });
    expect(threadOptionsFor({ ...spec, permission: "ask" }, models)).toMatchObject({ sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "user" });
    expect(threadOptionsFor({ ...spec, permission: "auto" }, models)).toMatchObject({ sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "auto_review" });
    expect(threadOptionsFor({ ...spec, permission: "full" }, models)).toMatchObject({ sandbox: "danger-full-access", approvalPolicy: "never" });
    for (const level of ["read", "ask", "auto"] as const) expect(threadOptionsFor({ ...spec, permission: level }, models).sandbox).not.toBe("danger-full-access");
  });

  it("passes only a model and reasoning level Codex listed", () => {
    expect(threadOptionsFor({ ...spec, effort: "Ultra" }, models).effort).toBe("ultra");
    expect(threadOptionsFor({ ...spec, model: "gpt-6.2-sol", effort: "Max" }, models).effort).toBeUndefined();
    expect(threadOptionsFor({ ...spec, model: "not-listed" }, models).model).toBeUndefined();
    expect(threadOptionsFor({ ...spec, model: "codex-default" }, [{ ...models[0], id: "codex-default" }]).model).toBeUndefined();
  });
});

describe("the command Codex runs, as the owner is shown it", () => {
  it("is the command, not the shell around it, with paths as the owner names them", () => {
    expect(commandOf(`/bin/zsh -lc "rg -n \\"TODO\\" ${FOLDER}/src"`, FOLDER)).toBe('rg -n "TODO" src');
    expect(commandOf("/bin/bash -lc 'cat missing.txt'", FOLDER)).toBe("cat missing.txt");
    expect(commandOf(`ls ${FOLDER}`, FOLDER)).toBe("ls .");
    expect(commandOf("x".repeat(200), FOLDER)).toHaveLength(140);
    // What the owner is asked to approve is never cut short: every line shows.
    expect(commandOf(`/bin/zsh -lc 'echo ok\nrm -rf ${FOLDER}/build'`, FOLDER, true)).toBe("echo ok\nrm -rf build");
    expect(commandOf("y".repeat(9000), FOLDER, true)).toMatch(/^y{8000}\n… and 1000 more characters$/);
  });
});

// A machine with a `codex` whose app server is played by the test: what Shiproom writes is read back, and the
// test answers each call and sends notifications and requests as Codex would.
type Spawned = { args: string[]; options: SpawnOptions; written: string[]; killed: boolean };
type Rpc = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown };
function machine(given: { installed?: boolean; status?: { code: number; err: string }; catalog?: { code: number; out: string }; bundled?: { code: number; out: string } } = {}) {
  const spawned: Spawned[] = [];
  const processes: Processes = {
    locate: async () => (given.installed === false ? null : "/opt/bin/codex"),
    async run(_command, args) {
      if (args[0] === "--version") return { code: 0, out: "codex-cli 0.171.0\n", err: "" };
      if (args[0] === "login") return { out: "", ...(given.status ?? { code: 0, err: "Logged in using ChatGPT\n" }) };
      if (args.includes("--bundled")) return { err: "", ...(given.bundled ?? { code: 1, out: "" }) };
      return { err: "", ...(given.catalog ?? { code: 0, out: CATALOG }) };
    },
    spawn(_command, args, options) {
      if (args.includes("stdio://")) {
        return { end() {}, kill() {}, write(line) {
          const { method, id } = JSON.parse(line);
          if (method === "initialize" || method === "account/read") void Promise.resolve().then(() => options.onLine(JSON.stringify({ id, result: method === "initialize" ? {} : { account: { type: "chatgpt", email: "owner@example.com", workspaceName: "Team", planType: "business" } } })));
        } };
      }
      const record: Spawned = { args, options, written: [], killed: false };
      spawned.push(record);
      const child: Child = { write: (l) => { record.written.push(l); }, end: () => {}, kill: () => { record.killed = true; options.onExit(null); } };
      return child;
    },
  };
  return { processes, spawned };
}

// The app server, as the test plays it.
function server(p: Spawned) {
  const sent = () => p.written.map((l) => JSON.parse(l) as Rpc);
  const calls = (method: string) => sent().filter((m) => m.method === method && m.id !== undefined);
  const say = (o: unknown) => p.options.onLine(line(o));
  return {
    sent, calls,
    /** Answers the latest call to `method`. */
    reply(method: string, result: unknown) { const c = calls(method).at(-1)!; say({ id: c.id, result }); },
    fail(method: string, message: string) { const c = calls(method).at(-1)!; say({ id: c.id, error: { code: -32600, message } }); },
    note(method: string, params: unknown) { say({ method, params }); },
    ask(id: number, method: string, params: unknown) { say({ id, method, params }); },
    /** The answer Shiproom wrote to a request of Codex's. */
    answered(id: number) { return sent().find((m) => m.id === id && m.method === undefined); },
    /** Starts the app server and its thread, as Codex does once asked. */
    boot(thread = "019e-thread-1", projects: unknown = {}) {
      this.reply("initialize", { userAgent: "codex" });
      this.reply("config/read", { config: { projects }, origins: {}, layers: null });
      this.reply(calls("thread/resume").length ? "thread/resume" : "thread/start", { thread: { id: thread } });
    },
    turn(id = "turn-1") { this.reply("turn/start", { turn: { id, status: "inProgress" } }); this.note("turn/started", { turn: { id } }); },
    done(status = "completed", error: unknown = null) { this.note("turn/completed", { threadId: "019e-thread-1", turn: { id: "turn-1", status, error } }); },
  };
}

async function session(m = machine(), s: SessionSpec = spec) {
  const provider = codex(m.processes);
  await provider.detect();
  const events: AgentEvent[] = [];
  return { ...m, provider, events, session: provider.start(s, (e) => events.push(e)) };
}

describe("the Codex adapter", () => {
  it("reports what is installed, how it is signed in and its models, without starting a model", async () => {
    const ready = codex(machine().processes, { cwd: FOLDER, clock: { now: () => 0, after: () => () => {} } });
    expect(await ready.detect()).toMatchObject({ id: "codex", name: "Codex", version: "0.171.0", status: "ready", signedIn: true, account: "ChatGPT", who: "owner@example.com", organization: "Team", plan: "business", usage: null, switchAccount: ["codex logout", "codex login"], help: "https://developers.openai.com/codex/cli" });
    expect(ready.models.map((m) => m.id)).toEqual(["gpt-6.2-sol", "gpt-6.2-astra"]);
    expect(await codex(machine({ installed: false }).processes).detect()).toMatchObject({ status: "missing", signedIn: false, fix: "curl -fsSL https://chatgpt.com/codex/install.sh | sh" });
    expect(await codex(machine({ status: { code: 1, err: "Not logged in\n" } }).processes).detect()).toMatchObject({ status: "signed-out", fix: "codex login" });
    expect(await codex(machine({ status: { code: 0, err: "Logged in using an API key - sk-proj-***ABCD\n" } }).processes).detect()).toMatchObject({ status: "ready", account: "API key" });
  });

  it("keeps the models it had when Codex cannot list them, and falls back to Codex's own choice when it never could", async () => {
    const m = machine();
    const provider = codex(m.processes);
    await provider.detect();
    m.processes.run = async (_c, args) => (args[0] === "debug" ? { code: 1, out: "", err: "boom" } : args[0] === "--version" ? { code: 0, out: "codex-cli 0.171.0", err: "" } : { code: 0, out: "", err: "Logged in using ChatGPT" });
    await provider.detect();
    expect(provider.models).toHaveLength(2);
    const blind = codex(machine({ catalog: { code: 1, out: "" } }).processes);
    await blind.detect();
    expect(blind.models.map((x) => x.id)).toEqual(["codex-default"]);
    const bundled = codex(machine({ catalog: { code: 0, out: "{}" }, bundled: { code: 0, out: CATALOG } }).processes);
    await bundled.detect();
    expect(bundled.models).toHaveLength(2);
  });

  it.each(["fast", "standard"] as const)("requests %s on a supported resumed turn while preserving effort", async speed => {
    const { spawned, session: agent } = await session(machine(), { ...spec, speed, resume: "existing" });
    agent.send("Hello");
    const rpc = server(spawned[0]);
    rpc.boot();
    expect(rpc.calls("turn/start")[0].params).toMatchObject({ serviceTierForTurn: speed === "fast" ? "priority" : "default", effort: "xhigh" });
    expect(threadOptionsFor({ ...spec, speed, model: "gpt-6.2-sol" }, modelsFrom(CATALOG)!)).not.toHaveProperty("serviceTier");
  });

  it.each(["on", "off"] as const)("applies the code mode override %s at startup", async codeMode => {
    const { spawned, session: s } = await session(machine(), { ...spec, codeMode });
    s.send("Hello");
    expect(spawned[0].args).toEqual(["app-server", codeMode === "on" ? "--enable" : "--disable", "code_mode"]);
  });

  it("starts the app server at the first message, in the project's folder, and starts the thread with the session's level", async () => {
    const { spawned, events, session: s } = await session(machine(), { ...spec, permission: "ask" });
    expect(spawned).toHaveLength(0);
    s.send("What is this?");
    expect(spawned[0]).toMatchObject({ args: ["app-server"], options: { cwd: FOLDER } });
    const codexServer = server(spawned[0]);
    expect(codexServer.calls("initialize")[0].params).toMatchObject({ clientInfo: { name: "shiproom" } });
    codexServer.reply("initialize", {});
    expect(codexServer.sent().some((m) => m.method === "initialized" && m.id === undefined)).toBe(true);
    expect(codexServer.calls("config/read")[0].params).toEqual({ includeLayers: false, cwd: FOLDER });
    codexServer.reply("config/read", { config: { projects: { [FOLDER]: { trust_level: "trusted" } } }, origins: {}, layers: null });
    expect(codexServer.calls("thread/start")[0].params).toEqual({
      cwd: FOLDER, model: "gpt-6.2-astra", sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "user", developerInstructions: 'Be brief.\nSay "done".',
      config: { features: { default_mode_request_user_input: true }, projects: { [FOLDER]: { trust_level: "trusted" } } },
    });
    expect(codexServer.calls("turn/start")).toHaveLength(0); // the words wait for the thread
    codexServer.reply("thread/start", { thread: { id: "019e-thread-1" } });
    expect(events[0]).toEqual({ type: "started", session: "019e-thread-1", model: "gpt-6.2-astra", paidBy: "subscription", version: "0.171.0" });
    expect(codexServer.calls("turn/start")[0].params).toEqual({ threadId: "019e-thread-1", input: [{ type: "text", text: "What is this?", text_elements: [] }], effort: "xhigh" });
  });

  it("follows a turn: the answer as it is written, the commands, the files changed, and the tokens it used", async () => {
    const { spawned, events, session: s } = await session();
    s.send("Hello");
    const c = server(spawned[0]);
    c.boot();
    c.turn();
    // A carried-on thread: its first total counts earlier sessions too, so the turn adds up its own calls.
    c.note("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens: 90_000, cachedInputTokens: 80_000, outputTokens: 900 }, last: { inputTokens: 1000, cachedInputTokens: 800, outputTokens: 10 } } });
    c.note("item/agentMessage/delta", { itemId: "m1", delta: "It is " });
    c.note("item/agentMessage/delta", { itemId: "m1", delta: "a notes app." });
    c.note("item/completed", { item: { id: "m1", type: "agentMessage", text: "It is a notes app." } });
    c.note("item/started", { item: { id: "c1", type: "commandExecution", command: `/bin/zsh -lc "ls ${FOLDER}/src"`, status: "inProgress" } });
    c.note("item/completed", { item: { id: "c1", type: "commandExecution", command: "", status: "completed", exitCode: 0 } });
    c.note("item/started", { item: { id: "f1", type: "fileChange", changes: [{ path: `${FOLDER}/README.md`, kind: "update" }], status: "inProgress" } });
    c.note("item/completed", { item: { id: "f1", type: "fileChange", changes: [], status: "declined" } });
    c.note("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens: 92_000, cachedInputTokens: 81_200, outputTokens: 940 }, last: { inputTokens: 2000, cachedInputTokens: 1200, outputTokens: 40 } } });
    c.note("account/rateLimits/updated", { rateLimits: { primary: { usedPercent: 31, resetsAt: 1_800_000_000 } } });
    c.done();
    expect(events.slice(1)).toEqual([
      { type: "writing", message: "m1", text: "It is " },
      { type: "writing", message: "m1", text: "It is a notes app." },
      { type: "said", message: "m1", text: "It is a notes app." },
      { type: "tool-started", call: "c1", tool: "Command", what: "ls src" },
      { type: "tool-finished", call: "c1", ok: true },
      { type: "tool-started", call: "f1", tool: "Edit", what: "README.md" },
      { type: "tool-finished", call: "f1", ok: false },
      { type: "usage-window", used: 0.31, resetsAt: 1_800_000_000_000, limited: false },
      // Codex counts cached input inside its input.
      { type: "turn-finished", usage: { input: 1000, output: 50, cacheRead: 2000, cacheWrite: 0 }, costUsd: null, interrupted: false },
    ]);
    // The next turn knows the total it began with, and is that less it.
    s.send("Again");
    c.turn();
    c.note("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens: 93_000, cachedInputTokens: 81_700, outputTokens: 960 }, last: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 } } });
    c.done();
    expect(events.at(-1)).toMatchObject({ usage: { input: 500, output: 20, cacheRead: 500, cacheWrite: 0 } });
  });

  it("takes up what is said during a turn when that turn is over", async () => {
    const { spawned, session: s } = await session();
    s.send("One");
    s.send("Two");
    const c = server(spawned[0]);
    c.boot();
    expect(c.calls("turn/start")).toHaveLength(1);
    c.turn();
    c.done();
    expect(c.calls("turn/start").map((m) => (m.params!.input as { text: string }[])[0].text)).toEqual(["One", "Two"]);
    expect(spawned).toHaveLength(1); // one app server for the whole session
  });

  it("asks the owner what Codex asks, and gives Codex each answer in the shape it wants", async () => {
    const { spawned, events, session: s } = await session(machine(), { ...spec, permission: "ask" });
    s.send("Run the tests");
    const c = server(spawned[0]);
    c.boot();
    c.turn();
    c.ask(90, "item/commandExecution/requestApproval", { threadId: "019e-thread-1", turnId: "turn-1", itemId: "c1", command: "npm test", reason: "Needs the network" });
    expect(events.at(-1)).toEqual({ type: "permission-asked", request: "90", tool: "Command", what: "npm test", why: "Needs the network", canRemember: true });
    c.ask(89, "item/commandExecution/requestApproval", { command: `npm test && ${"x".repeat(150)}` });
    expect((events.at(-1) as { what: string }).what).toHaveLength(162); // asked about, it is shown whole
    s.answer("89", false);
    s.answer("90", true, undefined, true);
    expect(c.answered(90)).toEqual({ id: 90, result: { decision: "acceptForSession" } });

    c.note("item/started", { item: { id: "f1", type: "fileChange", changes: [{ path: "/etc/hosts", kind: "update" }], status: "inProgress" } });
    c.ask(91, "item/fileChange/requestApproval", { itemId: "f1", reason: "Outside the project" });
    expect(events.at(-1)).toMatchObject({ type: "permission-asked", request: "91", tool: "Edit", what: "/etc/hosts" });
    s.answer("91", false);
    expect(c.answered(91)).toEqual({ id: 91, result: { decision: "decline" } });

    c.ask(92, "item/permissions/requestApproval", { reason: "Reach the network", permissions: { network: { enabled: true }, fileSystem: null } });
    s.answer("92", true);
    expect(c.answered(92)).toEqual({ id: 92, result: { permissions: { network: { enabled: true } }, scope: "turn" } });

    c.ask(93, "execCommandApproval", { command: ["git", "push"] });
    s.answer("93", false, "Not now.");
    expect(c.answered(93)).toEqual({ id: 93, result: { decision: { denied: { rejection: "Not now." } } } });

    const written = spawned[0].written.length;
    s.answer("93", true); // already answered
    s.answer("never", true);
    expect(spawned[0].written).toHaveLength(written);
  });

  it("keeps native question IDs and displays the requested network destination before approval", async () => {
    const { spawned, events, session: s } = await session(machine(), { ...spec, permission: "ask" });
    s.send("Verify");
    const c = server(spawned[0]);
    c.boot(); c.turn();
    c.ask(20, "item/tool/requestUserInput", { questions: [
      { id: "release", question: "Which channel?", options: [{ label: "Stable", description: "Everyone" }] },
      { id: "label", question: "Private label?", isSecret: true },
    ] });
    expect(events.at(-1)).toMatchObject({ type: "permission-asked", questions: [{ multiple: false }, { secret: true }] });
    s.answer("20", true, undefined, false, [["Stable"], ["owner choice"]]);
    expect(c.answered(20)?.result).toEqual({ answers: { release: { answers: ["Stable"] }, label: { answers: ["owner choice"] } } });
    c.ask(21, "item/commandExecution/requestApproval", { networkApprovalContext: { protocol: "https", host: "preview.example" } });
    expect(events.at(-1)).toMatchObject({ tool: "Network access", what: "https preview.example" });
    s.answer("21", false);
    expect(c.answered(21)?.result).toEqual({ decision: "decline" });
  });

  it("refuses any other request at once, and forgets what was asked once Codex no longer waits for it", async () => {
    const { spawned, events, session: s } = await session(machine(), { ...spec, permission: "ask" });
    s.send("Hello");
    const c = server(spawned[0]);
    c.boot();
    c.turn();
    c.ask(5, "item/tool/requestUserInput", { questions: [] });
    expect(c.answered(5)).toMatchObject({ id: 5, error: { code: -32601 } });
    expect(events.some((e) => e.type === "permission-asked")).toBe(false);
    c.ask(6, "item/commandExecution/requestApproval", { command: "ls" });
    c.note("serverRequest/resolved", { threadId: "019e-thread-1", requestId: 6 });
    s.answer("6", true);
    expect(c.answered(6)).toBeUndefined();
    c.ask(7, "item/commandExecution/requestApproval", { command: "ls" });
    c.done(); // a turn that ended asks nothing any more
    s.answer("7", true);
    expect(c.answered(7)).toBeUndefined();
  });

  it("stops a running turn through Codex's own request, once it knows which turn runs", async () => {
    const { spawned, events, session: s } = await session();
    s.interrupt(); // nothing is running
    s.send("Hello");
    const c = server(spawned[0]);
    c.boot();
    s.interrupt();
    expect(c.calls("turn/interrupt")).toHaveLength(0); // the turn has no id yet
    c.turn();
    expect(c.calls("turn/interrupt")[0].params).toEqual({ threadId: "019e-thread-1", turnId: "turn-1" });
    c.done("interrupted");
    expect(events.at(-1)).toMatchObject({ type: "turn-finished", interrupted: true });
    expect(spawned[0].killed).toBe(false);
  });

  it("carries a thread on, and ends the session when Codex no longer has it so the engine starts afresh", async () => {
    const { spawned, events, session: s } = await session(machine(), { ...spec, resume: "0199-gone" });
    s.send("Hello");
    const c = server(spawned[0]);
    c.reply("initialize", {});
    c.reply("config/read", { config: {} });
    expect(c.calls("thread/resume")[0].params).toMatchObject({ threadId: "0199-gone", cwd: FOLDER, sandbox: "read-only" });
    c.fail("thread/resume", "no rollout found for thread id 0199-gone");
    expect(events).toEqual([{ type: "closed", clean: false, why: "no rollout found for thread id 0199-gone" }]);
    s.send("Again");
    expect(c.calls("turn/start")).toHaveLength(0);
    // An id that could be read as anything else is never carried on.
    const odd = await session(machine(), { ...spec, resume: "--dangerously-bypass-approvals-and-sandbox" });
    odd.session.send("Hello");
    server(odd.spawned[0]).reply("initialize", {});
    server(odd.spawned[0]).reply("config/read", { config: {} });
    expect(server(odd.spawned[0]).calls("thread/resume")).toHaveLength(0);
  });

  it("says why a turn failed, from Codex's own words, and keeps the session", async () => {
    const { spawned, events, session: s } = await session();
    s.send("One");
    const c = server(spawned[0]);
    c.boot();
    c.turn();
    c.note("error", { error: { message: "Reconnecting…" }, willRetry: true });
    c.note("error", { error: { message: "You've hit your usage limit." }, willRetry: false });
    c.done("failed");
    expect(events.at(-1)).toEqual({ type: "turn-failed", why: "You've hit your usage limit." });
    s.send("Two");
    expect(c.calls("turn/start")).toHaveLength(2);
  });

  it("says why when the app server stops by itself, and nothing after that", async () => {
    const { spawned, events, session: s } = await session();
    s.send("Hello");
    spawned[0].options.onExit(1, "starting\nError: not logged in");
    server(spawned[0]).note("turn/started", { turn: { id: "x" } });
    s.send("Again");
    expect(events).toEqual([{ type: "closed", clean: false, why: "Error: not logged in" }]);
    expect(spawned).toHaveLength(1);
  });

  it("ends cleanly when closed, mid-turn or at rest, and says nothing after that", async () => {
    const busy = await session();
    busy.session.send("Hello");
    busy.session.close();
    expect(busy.spawned[0].killed).toBe(true);
    expect(busy.events).toEqual([{ type: "closed", clean: true, why: undefined }]);
    busy.session.send("After");
    expect(busy.spawned).toHaveLength(1);

    const resting = await session();
    resting.session.close();
    expect(resting.events).toEqual([{ type: "closed", clean: true, why: undefined }]);
  });

  it("only runs conversations: it never signs in, reads the account or changes Codex's settings", async () => {
    // Codex keeps the sign-in and everything about the account (docs/adr/0004). Whatever a session does,
    // Shiproom asks Codex for nothing but a thread and its turns.
    const { spawned, session: s } = await session(machine(), { ...spec, permission: "ask", resume: "019e-thread-1" });
    s.send("One");
    const c = server(spawned[0]);
    c.boot();
    c.turn();
    c.ask(1, "item/commandExecution/requestApproval", { command: "ls" });
    s.answer("1", true, undefined, true);
    s.interrupt();
    c.done("interrupted");
    s.send("Two");
    s.close();
    const methods = new Set(c.sent().flatMap((m) => (m.method ? [m.method] : [])));
    expect([...methods].sort()).toEqual(["config/read", "initialize", "initialized", "thread/resume", "turn/interrupt", "turn/start"]);
    // The owner's trust list is read; nothing about the account is, and no setting is written.
    expect([...methods].some((m) => /account|login|logout|write|batch|config\/(?!read$)/i.test(m))).toBe(false);
  });

  it("says the owner's own trust for the folder, so Codex neither loads an untrusted folder's settings nor writes trust", async () => {
    const trust = async (projects: unknown, resume?: string) => {
      const { spawned, session: s } = await session(machine(), { ...spec, permission: "ask", resume });
      s.send("Hi");
      const c = server(spawned[0]);
      c.boot("019e-thread-1", projects);
      const [start] = c.calls(resume ? "thread/resume" : "thread/start");
      return (start.params as { config: { projects: Record<string, { trust_level: string }> } }).config.projects[FOLDER]?.trust_level;
    };
    expect(await trust({ [FOLDER]: { trust_level: "trusted" } })).toBe("trusted");
    expect(await trust({ "/Users/me/Code": { trust_level: "trusted" } })).toBe("trusted"); // a folder above it
    expect(await trust({ "/Users/me/Code": { trust_level: "trusted" }, [FOLDER]: { trust_level: "untrusted" } })).toBe("untrusted");
    expect(await trust({ "/Users/me/Other": { trust_level: "trusted" } })).toBe("untrusted"); // never decided
    expect(await trust({})).toBe("untrusted");
    expect(await trust(null, "019e-thread-1")).toBe("untrusted"); // carried on, and nothing readable
    // A Codex too old to read its settings: the folder is untrusted and the conversation still starts.
    const { spawned, events, session: s } = await session(machine(), { ...spec, permission: "ask" });
    s.send("Hi");
    const c = server(spawned[0]);
    c.reply("initialize", {});
    c.fail("config/read", "Method not found");
    expect((c.calls("thread/start")[0].params as { config: unknown }).config).toEqual({ features: { default_mode_request_user_input: true }, projects: { [FOLDER]: { trust_level: "untrusted" } } });
    c.reply("thread/start", { thread: { id: "019e-thread-1" } });
    expect(events[0]).toMatchObject({ type: "started" });
  });

  it("gives a thread Shiproom's tools, and trusts an engineer's worktree as the owner trusted the project", async () => {
    const tree = "/Users/me/Library/Application Support/Shiproom/worktrees/p1/1.1";
    const { spawned, events, session: s } = await session(machine(), { ...spec, folder: tree, project: FOLDER, permission: "ask", tools: { url: "http://127.0.0.1:4100/mcp/abc", names: ["submit_for_review"] } });
    s.send("Start 1.1");
    const c = server(spawned[0]);
    expect(spawned[0].options.cwd).toBe(tree);
    c.boot("019e-thread-1", { [FOLDER]: { trust_level: "trusted" } });
    expect((c.calls("thread/start")[0].params as { config: unknown }).config).toEqual({
      features: { default_mode_request_user_input: true }, projects: { [tree]: { trust_level: "trusted" } }, mcp_servers: { shiproom: { url: "http://127.0.0.1:4100/mcp/abc" } },
    });
    c.turn();
    c.note("item/started", { item: { type: "mcpToolCall", id: "x1", server: "shiproom", tool: "submit_for_review", status: "inProgress" } });
    expect(events.at(-1)).toEqual({ type: "tool-started", call: "x1", tool: "Shiproom", what: "submit_for_review" });
  });

  it("reads trust by the nearest folder that has an answer", () => {
    expect(trustedIn({ "/a": { trust_level: "trusted" } }, "/a/b/c")).toBe(true);
    expect(trustedIn({ "/a": { trust_level: "trusted" }, "/a/b": { trust_level: "untrusted" } }, "/a/b/c")).toBe(false);
    expect(trustedIn({ "/a/b/c": { trust_level: "trusted" } }, "/a/b/c/")).toBe(true);
    expect(trustedIn({ "/a/bc": { trust_level: "trusted" } }, "/a/b")).toBe(false);
    expect(trustedIn({ "/a": "trusted" }, "/a")).toBe(false);
    expect(trustedIn({ "C:\\code": { trust_level: "trusted" } }, "C:/code/app")).toBe(true);
    expect(trustedIn({ "C:/code": { trust_level: "trusted" }, "C:\\code\\app": { trust_level: "untrusted" } }, "C:\\code\\app\\src")).toBe(false);
    expect(trustedIn(undefined, "/a")).toBe(false);
  });

  it("says so once when Codex is not installed", async () => {
    const { events, session: s } = await session(machine({ installed: false }));
    s.send("Hello");
    s.close();
    expect(events).toEqual([{ type: "closed", clean: false, why: "Codex isn't installed." }]);
  });
});

providerCompatibility({
  async startTurn() {
    const { events, session: agent, spawned } = await session();
    agent.send("Hello");
    const rpc = server(spawned[0]);
    rpc.boot();
    rpc.turn();
    return {
      events,
      writePartial: text => rpc.note("item/agentMessage/delta", { itemId: "partial", delta: text }),
      cancel() {
        agent.interrupt();
        expect(rpc.calls("turn/interrupt")).toHaveLength(1);
        rpc.done("interrupted");
      },
      disconnect: () => spawned[0].options.onExit(1, "Disconnected"),
    };
  },
  async expireSignIn() {
    const host = machine();
    const provider = codex(host.processes);
    expect((await provider.detect()).signedIn).toBe(true);
    host.processes.run = machine({ status: { code: 1, err: "Not logged in" } }).processes.run;
    return provider.detect();
  },
});
