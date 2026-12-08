// One Codex session over its app server: `codex app-server` speaks JSON-RPC, one message per line, in both
// directions. Shiproom starts or resumes a thread on it, starts a turn for each message, and is told
// everything the turn does as notifications. When Codex wants to do something the session's level does not
// cover, it asks Shiproom with a request of its own, and waits for the owner's answer.
//
// This is the only place that knows the app server's messages, confirmed against codex-cli 0.171.0. Anything
// it does not recognise is skipped, and a request it cannot answer is refused, so nothing waits forever.
import { questionsFrom } from "../questions";
import type { Child, Processes } from "@shiproom/host-port";
import type { AgentEvent, PaidBy, SessionSpec, Usage } from "@shiproom/protocol";
import type { AgentSession } from "@shiproom/provider-port";

type Json = Record<string, unknown>;
const obj = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown) => (typeof x === "string" ? x : "");
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

// Codex runs each command through a login shell: `/bin/zsh -lc "rg -n TODO"`. The owner is shown the command.
const SHELL = /^\S*\/(?:ba|z)?sh\s+-l?c\s+(["'])([\s\S]*)\1\s*$/;
// What the owner is asked to approve is shown whole: every line, since a second line can be the one that matters.
const ASKED_MAX = 8000;
export function commandOf(raw: string, folder: string, asked = false): string {
  const m = SHELL.exec(raw.trim());
  let c = m ? (m[1] === '"' ? m[2].replace(/\\(["\\$`])/g, "$1") : m[2]) : raw.trim();
  c = c.split(`${folder}/`).join("").split(folder).join("."); // inside the project, a path as the owner names it
  if (asked) return c.length > ASKED_MAX ? `${c.slice(0, ASKED_MAX)}\n… and ${c.length - ASKED_MAX} more characters` : c;
  const line = c.split("\n")[0];
  return line.length > 140 ? `${line.slice(0, 139)}…` : line;
}
const SERVER = "shiproom"; // the name Shiproom's tools are offered under
const inProject = (path: string, folder: string) => (path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path);

/**
 * Whether the owner has trusted this folder in Codex, from the trust list in their own Codex settings: the entry
 * for the folder, or else for the nearest folder above it that has one. A folder Codex has never been told about
 * is not trusted. Exported so a test can read the rule.
 *
 * Why it matters: given a folder nobody has decided about that has its own Codex settings or an AGENTS.md, the
 * app server trusts it by itself and writes that into the owner's settings (checked against codex-cli 0.171.0),
 * where the Codex CLI would first ask "Do you trust this directory?". So each conversation says the owner's own
 * answer out loud, and the app server neither loads an untrusted folder's settings, hooks and instructions nor
 * writes anything.
 */
export function trustedIn(projects: unknown, folder: string): boolean {
  if (!obj(projects)) return false;
  const windows = /^[a-z]:[\\/]/i.test(folder);
  const key = (value: string) => {
    const path = windows ? value.replaceAll("\\", "/") : value;
    let end = path.length;
    while (end > 0 && path[end - 1] === "/") end--;
    return path.slice(0, end);
  };
  const entries = new Map(Object.entries(projects).map(([path, value]) => [key(path), value]));
  let at = key(folder);
  while (at) {
    const entry = entries.get(at);
    if (obj(entry) && typeof entry.trust_level === "string") return entry.trust_level === "trusted";
    const slash = at.lastIndexOf("/");
    if (slash < 0) break;
    at = at.slice(0, slash);
  }
  return false;
}

/** What a thread is started or resumed with: everything about the session but the words of a turn. */
export interface ThreadOptions {
  model?: string;
  serviceTier?: "priority" | "default";
  effort?: string;
  sandbox: "read-only" | "workspace-write" | "danger-full-access";
  approvalPolicy: "never" | "on-request";
  approvalsReviewer: "user" | "auto_review";
}

interface Asked { id: number | string; method: string; params: Json }

export function codexSession(
  processes: Processes, path: string, spec: SessionSpec, thread: ThreadOptions,
  given: { paidBy: PaidBy; version?: string; resume?: string },
  report: (event: AgentEvent) => void,
): AgentSession {
  const folder = spec.folder;
  let child: Child | null = null;
  let over = false; // closed has been reported: nothing follows it
  let closing = false; // the engine asked for the end
  let threadId = "";
  let started = false; // `started` has been reported
  let turnId = ""; // the turn that runs, once Codex has named it
  let running = false; // a turn was asked for and has not ended
  let stopping = false;
  let problem = ""; // the last error Codex reported in this turn
  let usedBefore: Usage | null = null; // the thread's tokens when the turn began
  let usedNow: Usage | null = null;
  let usedLast: Usage | null = null; // what this turn's model calls used, one by one, when no total before it is known
  const waiting: string[] = [];
  const asked = new Map<string, Asked>(); // the owner's answers Codex is waiting for, by request
  const replies = new Map<number, (result: Json | null, error: string) => void>();
  const writing = new Map<string, string>(); // each message's text so far
  const changes = new Map<string, string>(); // the files each change touches, as the owner names them
  let next = 0;

  const end = (clean: boolean, why?: string) => {
    if (over) return;
    over = true; child = null; waiting.length = 0; asked.clear();
    report({ type: "closed", clean, why });
  };
  const write = (message: Json) => child?.write(JSON.stringify(message));
  function call(method: string, params: unknown, then: (result: Json | null, error: string) => void) {
    const id = ++next;
    replies.set(id, then);
    write({ id, method, params });
  }

  const usageOf = (u: unknown): Usage => {
    const x = obj(u) ? u : {};
    const cached = num(x.cachedInputTokens), written = num(x.cacheWriteInputTokens);
    // Codex counts cached input inside its input, and reasoning inside its output.
    return { input: Math.max(0, num(x.inputTokens) - cached - written), output: num(x.outputTokens), cacheRead: cached, cacheWrite: written };
  };
  const minus = (a: Usage, b: Usage): Usage => ({ input: Math.max(0, a.input - b.input), output: Math.max(0, a.output - b.output), cacheRead: Math.max(0, a.cacheRead - b.cacheRead), cacheWrite: Math.max(0, a.cacheWrite - b.cacheWrite) });
  const plus = (a: Usage | null, b: Usage): Usage => (a ? { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite } : b);
  // A turn's tokens are the thread's total less what it had when the turn began. A carried-on thread's first
  // total also counts its earlier sessions, so until a total is known the turn adds up its own calls instead.
  const turnUsage = (): Usage => (usedNow && usedBefore ? minus(usedNow, usedBefore) : usedLast ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

  function turnEnded(event: AgentEvent) {
    running = false; turnId = ""; stopping = false; problem = "";
    usedBefore = usedNow; usedLast = null;
    asked.clear(); // what was asked during the turn is no longer asked
    writing.clear();
    report(event);
    const text = waiting.shift();
    if (text !== undefined && !over) turn(text);
  }

  function turn(text: string) {
    running = true;
    usedBefore = usedNow; usedLast = null;
    call("turn/start", { threadId, input: [{ type: "text", text, text_elements: [] }], ...(thread.serviceTier && { serviceTierForTurn: thread.serviceTier }), ...(thread.effort ? { effort: thread.effort } : {}) }, (result, error) => {
      if (over) return;
      if (error) return turnEnded({ type: "turn-failed", why: error });
      const t = obj(result) && obj(result.turn) ? result.turn : {};
      turnId ||= str(t.id);
      if (stopping) interruptNow();
    });
  }
  function interruptNow() {
    if (threadId && turnId) call("turn/interrupt", { threadId, turnId }, () => {});
  }

  function item(kind: "started" | "completed", it: Json) {
    const id = str(it.id);
    switch (it.type) {
      case "agentMessage":
        if (kind === "completed" && str(it.text)) report({ type: "said", message: id, text: str(it.text) });
        return;
      case "commandExecution":
        if (kind === "started") return report({ type: "tool-started", call: id, tool: "Command", what: commandOf(str(it.command), folder) });
        return report({ type: "tool-finished", call: id, ok: it.status === "completed" && (it.exitCode === 0 || it.exitCode === null) });
      case "fileChange": {
        const paths = Array.isArray(it.changes) ? it.changes.flatMap((c) => (obj(c) && str(c.path) ? [inProject(str(c.path), folder)] : [])) : [];
        changes.set(id, paths.join(", "));
        if (kind === "started") return report({ type: "tool-started", call: id, tool: "Edit", what: paths.join(", ") });
        return report({ type: "tool-finished", call: id, ok: it.status === "completed" });
      }
      case "webSearch":
        if (kind === "started") return report({ type: "tool-started", call: id, tool: "WebSearch", what: str(it.query).split("\n")[0].slice(0, 140) });
        return report({ type: "tool-finished", call: id, ok: true });
      case "mcpToolCall":
        if (kind === "started") return report(it.server === SERVER ? { type: "tool-started", call: id, tool: "Shiproom", what: str(it.tool) } : { type: "tool-started", call: id, tool: `${str(it.server)} ${str(it.tool)}`.trim(), what: "" });
        return report({ type: "tool-finished", call: id, ok: it.status === "completed" });
      default:
        return; // the owner's own message, reasoning, a plan: nothing more to show
    }
  }

  function notified(method: string, p: Json) {
    switch (method) {
      case "turn/started":
        if (obj(p.turn)) turnId = str(p.turn.id) || turnId;
        if (stopping) interruptNow();
        return;
      case "item/agentMessage/delta": {
        const id = str(p.itemId);
        const text = (writing.get(id) ?? "") + str(p.delta);
        writing.set(id, text);
        return report({ type: "writing", message: id, text });
      }
      case "item/started":
      case "item/completed":
        return obj(p.item) ? item(method === "item/started" ? "started" : "completed", p.item) : undefined;
      case "thread/tokenUsage/updated":
        if (!obj(p.tokenUsage)) return;
        usedNow = usageOf(p.tokenUsage.total);
        if (obj(p.tokenUsage.last)) usedLast = plus(usedLast, usageOf(p.tokenUsage.last));
        return;
      case "account/rateLimits/updated": {
        const limits = obj(p.rateLimits) ? p.rateLimits : {};
        const primary = obj(limits.primary) ? limits.primary : null;
        if (!primary) return;
        return report({
          type: "usage-window", used: typeof primary.usedPercent === "number" ? primary.usedPercent / 100 : null,
          resetsAt: typeof primary.resetsAt === "number" ? primary.resetsAt * 1000 : null, limited: !!limits.rateLimitReachedType,
        });
      }
      case "serverRequest/resolved":
        if (asked.delete(String(p.requestId))) report({ type: "request-expired", request: String(p.requestId) });
        return;
      case "error":
        if (obj(p.error) && p.willRetry !== true) problem = str(p.error.message) || problem;
        return;
      case "turn/completed": {
        if (!running) return;
        const t = obj(p.turn) ? p.turn : {};
        const used = turnUsage();
        if (t.status === "failed" && !stopping) {
          const why = obj(t.error) ? str(t.error.message) : "";
          return turnEnded({ type: "turn-failed", why: why || problem || "Codex stopped without saying why." });
        }
        return turnEnded({ type: "turn-finished", usage: used, costUsd: null, interrupted: t.status === "interrupted" || stopping });
      }
      default:
        return;
    }
  }

  // Codex asks before it does what the session's level does not cover. The owner answers in Shiproom.
  function requested(id: number | string, method: string, p: Json) {
    const key = String(id);
    const ask = (tool: string, what: string, why?: string) => {
      asked.set(key, { id, method, params: p });
      report({ type: "permission-asked", request: key, tool, what, why: why || undefined, canRemember: true });
    };
    switch (method) {
      case "item/tool/requestUserInput": {
        const questions = questionsFrom(p.questions, "codex");
        if (!questions) break;
        asked.set(key, { id, method, params: p });
        return report({ type: "permission-asked", request: key, tool: "Codex", what: "", questions });
      }
      case "item/commandExecution/requestApproval":
      case "execCommandApproval": {
        const command = commandOf(Array.isArray(p.command) ? p.command.join(" ") : str(p.command), folder, true);
        const network = obj(p.networkApprovalContext) ? p.networkApprovalContext : undefined;
        const destination = network && str(network.host) ? `${str(network.protocol)} ${str(network.host)}`.trim() : "";
        const where = p.cwd && p.cwd !== folder ? str(p.cwd) : "";
        return ask(destination ? "Network access" : "Command", [command, where, destination].filter(Boolean).join("\n"), str(p.reason));
      }
      case "item/fileChange/requestApproval":
      case "applyPatchApproval":
        return ask("Edit", changes.get(str(p.itemId)) || str(p.grantRoot) || "files", str(p.reason));
      case "item/permissions/requestApproval":
        return ask("Permissions", JSON.stringify(p.permissions ?? {}, null, 2), str(p.reason));
      default: break;
    }
    const message = `Shiproom cannot answer this Codex request (${method}).`;
    report({ type: "refused", tool: method, why: message });
    write({ id, error: { code: -32601, message } });
  }

  function heard(line: string) {
    let m: unknown;
    try { m = JSON.parse(line); } catch { return; } // not JSON: something printed that is not a message
    if (!obj(m) || over) return;
    const method = str(m.method);
    if ((typeof m.id === "number" || typeof m.id === "string") && method) return requested(m.id, method, obj(m.params) ? m.params : {});
    if (typeof m.id === "number" && !method) {
      const then = replies.get(m.id);
      replies.delete(m.id);
      return then?.(obj(m.result) ? m.result : null, obj(m.error) ? str(m.error.message) || "Codex refused." : "");
    }
    if (method) notified(method, obj(m.params) ? m.params : {});
  }

  function open() {
    child = processes.spawn(path, spec.codeMode ? ["app-server", spec.codeMode === "on" ? "--enable" : "--disable", "code_mode"] : ["app-server"], {
      cwd: folder,
      onLine: heard,
      onExit(code, why) {
        child = null;
        if (closing) return end(true);
        const said = why?.trim().split("\n").filter(Boolean).at(-1);
        end(false, said || (code === null ? "Codex could not be started." : `Codex stopped by itself (exit ${code}).`));
      },
    });
    call("initialize", { clientInfo: { name: "shiproom", title: "Shiproom", version: "0.0.0" }, capabilities: null }, (_r, error) => {
      if (over) return;
      if (error) return end(false, error);
      write({ method: "initialized" });
      // Read only: the owner's trust list, as their Codex settings hold it. Unreadable, the folder is untrusted.
      call("config/read", { includeLayers: false, cwd: folder }, (read) => {
        if (over) return;
        const projects = obj(read) && obj(read.config) ? read.config.projects : null;
        // A worktree of the project is trusted as the project is.
        const trust = trustedIn(projects, spec.project ?? folder) ? "trusted" : "untrusted";
        // Shiproom's tools, as a server of the thread's own: nothing is written to the owner's settings for it.
        const servers = spec.tools?.names.length ? { mcp_servers: { [SERVER]: { url: spec.tools.url } } } : {};
        startThread({ features: { default_mode_request_user_input: true }, projects: { [folder]: { trust_level: trust } }, ...servers });
      });
    });
  }

  function startThread(config: Json) {
    const params = {
      cwd: folder, model: thread.model ?? null, sandbox: thread.sandbox, approvalPolicy: thread.approvalPolicy,
      approvalsReviewer: thread.approvalsReviewer, developerInstructions: spec.instructions, config,
    };
    const resuming = !!given.resume;
    call(resuming ? "thread/resume" : "thread/start", resuming ? { threadId: given.resume, ...params } : params, (result, failed) => {
      if (over) return;
      // A thread Codex no longer has: the session never began, and the engine starts afresh.
      if (failed) return end(false, failed);
      const t = obj(result) && obj(result.thread) ? result.thread : {};
      threadId = str(t.id);
      if (!threadId) return end(false, "Codex did not say which conversation this is.");
      started = true;
      report({ type: "started", session: threadId, model: spec.model, paidBy: given.paidBy, version: given.version });
      const text = waiting.shift();
      if (text !== undefined) turn(text);
    });
  }

  return {
    send(text) {
      if (over) return;
      if (!child) open();
      if (!started || running) waiting.push(text); else turn(text);
    },
    interrupt() {
      if (over || !running) return;
      stopping = true;
      interruptNow();
    },
    answer(request, allow, why, remember, answers) {
      const a = asked.get(request);
      if (!a || over) return;
      asked.delete(request);
      const legacy = a.method === "execCommandApproval" || a.method === "applyPatchApproval";
      let result: unknown;
      if (a.method === "item/tool/requestUserInput") {
        const fields = a.params.questions as { id: string }[];
        result = { answers: allow && answers ? Object.fromEntries(fields.map((q,i) => [q.id, { answers: answers[i] }])) : {} };
      } else if (a.method === "item/permissions/requestApproval") {
        const wanted = obj(a.params.permissions) ? a.params.permissions : {};
        const granted = Object.fromEntries(Object.entries(wanted).filter(([, v]) => v !== null));
        result = { permissions: allow ? granted : {}, scope: remember ? "session" : "turn" };
      } else if (legacy) {
        result = { decision: !allow ? { denied: { rejection: why ?? "The owner said no." } } : remember ? "approved_for_session" : "approved" };
      } else {
        result = { decision: !allow ? "decline" : remember ? "acceptForSession" : "accept" };
      }
      write({ id: a.id, result });
    },
    close() {
      if (over) return;
      closing = true;
      waiting.length = 0;
      if (!child) return end(true);
      child.kill(); // the thread is kept by Codex as it goes: a later session carries it on
    },
  };
}
