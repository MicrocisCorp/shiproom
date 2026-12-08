// The adapter for Codex: OpenAI's own program, as the owner installed and signed in to it. Shiproom starts it,
// hands it the owner's words and reads what it does. It shows no sign-in of its own, keeps no token and
// changes nothing about the program (docs/adr/0004).
//
// A session is one `codex app-server`, the interface Codex's own apps drive it through (session.ts): it streams
// what is written, says what each command and edit is, and asks before what the session's level does not
// cover, so the owner answers in Shiproom. Each level is Codex's own sandbox and approval setting.
import type { Child, Clock, Processes } from "@shiproom/host-port";
import type { AgentEvent, Model, PaidBy, Provider, SessionSpec } from "@shiproom/protocol";
import type { AgentProvider, AgentSession, Capability } from "@shiproom/provider-port";
import { codexSession, type ThreadOptions } from "./session";

import { effortLabel, effortOption } from "../effort";

const NAME = "Codex";
const CLI = "codex";
// The vendor's own installer and guide (github.com/openai/codex). Shiproom shows them; it never runs them.
const INSTALL = "curl -fsSL https://chatgpt.com/codex/install.sh | sh";
const HELP = "https://developers.openai.com/codex/cli";
const CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>(["resume", "interrupt", "commands", "usage-window", "permission-requests"]);

// The model Codex would pick itself, for when its catalog cannot be read: no model is named on the command line.
const OWN_DEFAULT: Model = { id: "codex-default", name: "Codex's default", provider: "codex", note: "The model Codex picks itself", reasoning: ["Low", "Medium", "High"], defaultReasoning: "Medium" };
// A model's name and a thread's id come from outside: only ones shaped like a name reach a command line.
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const THREAD = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/** The models in what `codex debug models` prints: the ones Codex lists in its own picker, in its order. */
export function modelsFrom(printed: string): Model[] | null {
  let parsed: unknown;
  try { parsed = JSON.parse(printed); } catch { return null; }
  const list = parsed && typeof parsed === "object" && Array.isArray((parsed as { models?: unknown }).models) ? (parsed as { models: unknown[] }).models : null;
  if (!list) return null;
  const models: (Model & { priority: number })[] = [];
  for (const m of list) {
    if (!m || typeof m !== "object") continue;
    const x = m as Record<string, unknown>;
    if (x.visibility !== "list" || typeof x.slug !== "string" || !SLUG.test(x.slug)) continue;
    const levels = Array.isArray(x.supported_reasoning_levels) ? x.supported_reasoning_levels.map((l) => effortLabel(l && typeof l === "object" ? (l as { effort?: unknown }).effort : l)) : [];
    const reasoning = [...new Set(levels.filter((label): label is string => !!label))];
    models.push({
      id: x.slug,
      name: typeof x.display_name === "string" && x.display_name.trim() ? x.display_name.trim().slice(0, 60) : x.slug,
      provider: "codex",
      note: typeof x.description === "string" ? x.description.trim().slice(0, 120) : "",
      ...(Array.isArray(x.service_tiers)
        ? x.service_tiers.some(t => t?.id === "priority") && { supportsFastMode: true }
        : Array.isArray(x.additional_speed_tiers) && x.additional_speed_tiers.includes("fast") && { supportsFastMode: true }),
      reasoning,
      defaultReasoning: effortLabel(x.default_reasoning_level) ?? reasoning[0] ?? "",
      priority: typeof x.priority === "number" ? x.priority : Number.MAX_SAFE_INTEGER,
    });
  }
  return models.sort((a, b) => a.priority - b.priority).map(({ priority: _, ...m }) => m);
}

// Each level as Codex's own setting: its sandbox, whether it asks, and who answers. "Ask for approval" and
// "Approve for me" are what Codex's own apps call them: edits in the project are free, and what goes beyond it
// (another folder, the network) is asked of the owner, or of Codex's own reviewer.
const LEVELS: Record<SessionSpec["permission"], Pick<ThreadOptions, "sandbox" | "approvalPolicy" | "approvalsReviewer">> = {
  read: { sandbox: "read-only", approvalPolicy: "never", approvalsReviewer: "user" },
  ask: { sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "user" },
  auto: { sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "auto_review" },
  full: { sandbox: "danger-full-access", approvalPolicy: "never", approvalsReviewer: "user" },
};

/** What a session's thread is started with. Exported so a test can read exactly what Codex is asked for. */
export function threadOptionsFor(spec: SessionSpec, models: Model[]): ThreadOptions {
  const model = models.find((m) => m.id === spec.model);
  const effort = model && spec.effort && model.reasoning.includes(spec.effort) ? effortOption(spec.effort) : undefined;
  return {
    ...LEVELS[spec.permission] ?? LEVELS.read,
    model: model && model.id !== OWN_DEFAULT.id && SLUG.test(model.id) ? model.id : undefined,
    ...(spec.speed && model?.supportsFastMode && { serviceTier: spec.speed === "fast" ? "priority" as const : "default" as const }),
    effort,
  };
}

/** Read only the active account profile. Older servers can omit it and still run sessions. */
function readAccount(processes: Processes, path: string, { cwd, clock }: { cwd: string; clock: Clock }): Promise<Partial<Provider>> {
  return new Promise(resolve => {
    let child: Child;
    let done = false;
    const finish = (profile: Partial<Provider> = {}) => {
      if (done) return;
      done = true;
      cancelTimer();
      child?.kill();
      resolve(profile);
    };
    const cancelTimer = clock.after(3500, finish);
    child = processes.spawn(path, ["app-server", "--listen", "stdio://"], {
      cwd, onExit: () => finish(),
      onLine(line) {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg?.id === 1 && msg.result) {
          child.write(JSON.stringify({ method: "initialized" }));
          child.write(JSON.stringify({ id: 2, method: "account/read", params: { refreshToken: false } }));
        } else if (msg?.id === 2) {
          const a = msg.result?.account;
          if (a?.type !== "chatgpt") return finish();
          finish({
            who: typeof a.email === "string" ? a.email.trim() : undefined,
            organization: typeof a.workspaceName === "string" ? a.workspaceName.trim() : undefined,
            plan: typeof a.planType === "string" && a.planType !== "unknown" ? a.planType : "",
          });
        } else if (msg?.id === 1 && msg.error) finish();
      },
    });
    child.write(JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "shiproom", version: "0.1" } } }));
  });
}

export function codex(processes: Processes, probe?: { cwd: string; clock: Clock }): AgentProvider {
  let path: string | null = null;
  let models: Model[] = [];
  let paidBy: PaidBy = "unknown";
  let version = "";

  async function catalog(at: string) {
    const live = await processes.run(at, ["debug", "models"], { timeoutMs: 20_000 });
    const read = live.code === 0 ? modelsFrom(live.out) : null;
    if (read?.length) return read;
    if (models.length) return models; // the list it gave before still stands
    const bundled = await processes.run(at, ["debug", "models", "--bundled"], { timeoutMs: 20_000 });
    return (bundled.code === 0 ? modelsFrom(bundled.out) : null) ?? [];
  }

  async function detect(): Promise<Provider> {
    const base = { id: "codex" as const, name: NAME, cli: CLI, version: "", account: "", plan: "", signedIn: false, usage: null, windowResets: "", help: HELP };
    path = await processes.locate(CLI);
    if (!path) { paidBy = "unknown"; return { ...base, status: "missing", fix: INSTALL }; }
    version = (await processes.run(path, ["--version"], { timeoutMs: 10_000 })).out.trim().split(/\s+/).at(-1) ?? "";
    const found = await catalog(path);
    models = found.length ? found : [OWN_DEFAULT];
    // Says how Codex is signed in, and starts no model. It ends with 1 when it is not. It prints on its error
    // output; neither stream names the account, and the token file that would is never read.
    const auth = await processes.run(path, ["login", "status"], { timeoutMs: 15_000 });
    const said = `${auth.out}\n${auth.err}`;
    if (auth.code !== 0 || /not logged in/i.test(said)) { paidBy = "unknown"; return { ...base, version, status: "signed-out", fix: `${CLI} login` }; }
    const key = /api key/i.test(said);
    paidBy = key ? "api-key" : /chatgpt/i.test(said) ? "subscription" : "unknown";
    return {
      ...base, version, signedIn: true, status: "ready",
      account: key ? "API key" : paidBy === "subscription" ? "ChatGPT" : "Signed in",
      ...(paidBy === "subscription" && probe ? await readAccount(processes, path, probe) : {}),
      switchAccount: [`${CLI} logout`, `${CLI} login`],
    };
  }

  function start(spec: SessionSpec, report: (event: AgentEvent) => void): AgentSession {
    if (!path) {
      let told = false;
      const gone = () => { if (!told) { told = true; report({ type: "closed", clean: false, why: `${NAME} isn't installed.` }); } };
      return { send: gone, interrupt() {}, answer() {}, close: gone };
    }
    // An id from the log is untrusted (record 0007): only one shaped like an id is carried on.
    const resume = spec.resume && THREAD.test(spec.resume) ? spec.resume : undefined;
    return codexSession(processes, path, spec, threadOptionsFor(spec, models), { paidBy, version: version || undefined, resume }, report);
  }

  return { id: "codex", get models() { return models; }, has: (c) => CAPABILITIES.has(c), detect, start };
}
