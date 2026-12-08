// Claude Code's own output, turned into the common events. Claude Code prints one JSON object per line
// (its "stream-json" output); this reads one object at a time and says what it means for the session.
//
// It is the only place that knows those objects' shapes, confirmed against Claude Code 2.1.336. Anything it
// does not recognise is skipped, so a newer version that says more does not break a session.
import { questionsFrom } from "../questions";
import { NO_USAGE, type AgentEvent, type PaidBy, type Usage } from "@shiproom/protocol";

type Json = Record<string, unknown>;
const obj = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown) => (typeof x === "string" ? x : "");
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);

// A tool call in a few words: the file it reads, the pattern it searches for, the command it runs.
// What it looks for comes before where it looks: a search is known by its pattern, not by the folder.
const WHAT = ["file_path", "pattern", "command", "query", "url", "path", "description", "prompt"];
// What the owner is asked to approve is shown whole: every line, since a second line can be the one that matters.
const ASKED_MAX = 8000;
const whole = (text: string) => (text.length > ASKED_MAX ? `${text.slice(0, ASKED_MAX)}\n… and ${text.length - ASKED_MAX} more characters` : text);

function whatOf(input: unknown, folder: string, asked = false): string {
  if (!obj(input)) return "";
  for (const key of WHAT) {
    const v = input[key];
    if (typeof v !== "string" || !v) continue;
    // Inside the project a path is named as the owner would name it; the project itself needs no name.
    if (v === folder || v === `${folder}/`) return "the project";
    const short = v.startsWith(`${folder}/`) ? v.slice(folder.length + 1) : v;
    if (asked) return whole(short);
    const line = short.split("\n")[0];
    return line.length > 140 ? `${line.slice(0, 139)}…` : line;
  }
  return "";
}

/** A permission Claude Code asked for: what the tool was to be called with, and the rules it suggests to remember the answer by. */
export interface Asked { input: Json; suggestions: Json[] }

export interface Translator {
  /** One line of Claude Code's output. Returns what it means, in order; often nothing. */
  read(line: string): AgentEvent[];
  /** What Claude Code is to be told back, as lines: a refusal of each request this session does not answer. */
  replies(): string[];
  /** A request still waiting for the owner's answer, which is then no longer waiting. */
  asked(request: string): Asked | undefined;
  /** The next turn's end is the owner stopping it, not the agent finishing. */
  interrupting(): void;
}

export function translator(folder: string, readOnly = false): Translator {
  let started = false;
  let stopping = false;
  let costSoFar = 0; // Claude Code reports the cost of the whole process; a turn's cost is what was added
  // The text of each message as it is written: its blocks, by their place in the message.
  const writing = new Map<string, string[]>();
  const said = new Map<string, string[]>(); // the finished text blocks of each message, in the order they arrive
  let current = ""; // the message being streamed
  const waiting = new Map<string, Asked>(); // permission requests the owner has not answered
  let out: string[] = [];

  // Claude Code asks the host before what the session's permission mode does not cover. Any other kind of
  // request is not one this session offers, and is refused at once so nothing waits on it.
  function control(o: Json): AgentEvent[] {
    const request = obj(o.request) ? o.request : {};
    const id = str(o.request_id);
    if (!id) return [];
    if (request.subtype !== "can_use_tool") {
      out.push(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: id, error: "Shiproom does not answer this request." } }));
      return [{ type: "refused", tool: str(request.subtype) || "Claude Code", why: "Shiproom cannot answer this Claude Code request." }];
    }
    const input = obj(request.input) ? request.input : {};
    const suggestions = Array.isArray(request.permission_suggestions) ? request.permission_suggestions.filter((s): s is Json => obj(s) && s.type === "addRules") : [];
    const tool = str(request.tool_name) || str(request.display_name);
    if (tool === "AskUserQuestion") {
      const questions = questionsFrom(input.questions, "claude");
      if (questions) {
        waiting.set(id, { input, suggestions: [] });
        return [{ type: "permission-asked", request: id, tool, what: "", questions }];
      }
    }
    if (readOnly || tool === "AskUserQuestion") {
      out.push(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id,
        response: { behavior: "deny", message: readOnly ? "This role has read-only access." : "Unrecognized question format." } } }));
      return [];
    }
    waiting.set(id, { input, suggestions });
    return [{ type: "permission-asked", request: id, tool, what: whatOf(input, folder, true), why: str(request.description) || str(request.decision_reason) || undefined, canRemember: suggestions.length > 0 }];
  }

  const textOf = (blocks: string[]) => blocks.filter(Boolean).join("\n\n");

  function stream(event: Json): AgentEvent[] {
    if (event.type === "message_start") { current = str(obj(event.message) ? event.message.id : ""); writing.set(current, []); return []; }
    const blocks = writing.get(current);
    if (!blocks || typeof event.index !== "number") return [];
    if (event.type === "content_block_delta" && obj(event.delta) && event.delta.type === "text_delta") {
      blocks[event.index] = (blocks[event.index] ?? "") + str(event.delta.text);
      return [{ type: "writing", message: current, text: textOf(blocks) }];
    }
    return [];
  }

  function assistant(o: Json): AgentEvent[] {
    const message = obj(o.message) ? o.message : {};
    const id = str(message.id);
    const out: AgentEvent[] = [];
    for (const block of Array.isArray(message.content) ? message.content : []) {
      if (!obj(block)) continue;
      if (block.type === "text" && str(block.text)) {
        const blocks = said.get(id) ?? [];
        blocks.push(str(block.text));
        said.set(id, blocks);
        out.push({ type: "said", message: id, text: textOf(blocks) });
      } else if (block.type === "tool_use") {
        // One of Shiproom's own tools is named as Shiproom: what it carries arrives by the tool server, not here.
        const own = /^mcp__shiproom__(\w+)$/.exec(str(block.name));
        out.push(own ? { type: "tool-started", call: str(block.id), tool: "Shiproom", what: own[1] } : { type: "tool-started", call: str(block.id), tool: str(block.name), what: whatOf(block.input, folder) });
      }
    }
    return out;
  }

  function toolResults(o: Json): AgentEvent[] {
    const message = obj(o.message) ? o.message : {};
    const out: AgentEvent[] = [];
    for (const block of Array.isArray(message.content) ? message.content : []) {
      if (obj(block) && block.type === "tool_result") out.push({ type: "tool-finished", call: str(block.tool_use_id), ok: block.is_error !== true });
    }
    return out;
  }

  function window(o: Json): AgentEvent[] {
    const info = obj(o.rate_limit_info) ? o.rate_limit_info : {};
    const windows = obj(info.unifiedWindows) ? info.unifiedWindows : {};
    const mine = windows[str(info.rateLimitType)];
    const used = typeof info.utilization === "number" ? info.utilization : obj(mine) && typeof mine.utilization === "number" ? mine.utilization : null;
    return [{ type: "usage-window", used, resetsAt: typeof info.resetsAt === "number" ? info.resetsAt * 1000 : null, limited: info.status === "rejected" }];
  }

  function result(o: Json): AgentEvent[] {
    const total = num(o.total_cost_usd);
    const cost = Math.max(0, total - costSoFar);
    costSoFar = Math.max(costSoFar, total);
    const u = obj(o.usage) ? o.usage : {};
    const usage: Usage = obj(o.usage)
      ? { input: num(u.input_tokens), output: num(u.output_tokens), cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens) }
      : NO_USAGE;
    const interrupted = stopping;
    stopping = false;
    writing.clear(); said.clear();
    if (o.is_error === true && !interrupted) {
      const errors = Array.isArray(o.errors) ? o.errors.filter((e) => typeof e === "string").join(" ") : "";
      return [{ type: "turn-failed", why: errors || str(o.result) || "Claude Code stopped without saying why." }];
    }
    return [{ type: "turn-finished", usage, costUsd: typeof o.total_cost_usd === "number" ? cost : null, interrupted }];
  }

  return {
    interrupting() { stopping = true; },
    replies() { const lines = out; out = []; return lines; },
    asked(request) { const a = waiting.get(request); waiting.delete(request); return a; },
    read(line) {
      let o: unknown;
      try { o = JSON.parse(line); } catch { return []; } // not JSON: a warning the tool printed, not an event
      if (!obj(o)) return [];
      switch (o.type) {
        case "system":
          if (o.subtype === "init" && !started) {
            started = true;
            const paidBy: PaidBy = o.apiKeySource === "none" ? "subscription" : typeof o.apiKeySource === "string" ? "api-key" : "unknown";
            return [{ type: "started", session: str(o.session_id), model: str(o.model), paidBy, version: str(o.claude_code_version) || undefined }];
          }
          if (o.subtype === "permission_denied") return [{ type: "refused", tool: str(o.tool_name), why: str(o.message) }];
          return [];
        case "stream_event": return obj(o.event) ? stream(o.event) : [];
        case "assistant": return assistant(o);
        case "user": return toolResults(o);
        case "rate_limit_event": return window(o);
        case "result": waiting.clear(); return result(o); // a turn that ended asks nothing any more
        case "control_request": return control(o);
        case "control_cancel_request": return waiting.delete(str(o.request_id)) ? [{ type: "request-expired", request: str(o.request_id) }] : [];
        default: return [];
      }
    },
  };
}
