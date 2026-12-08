// The tools Shiproom offers the agents on a team, and the one check every call to them passes (record 0005).
// An agent says what it wants Shiproom to show or do by calling one of them: a proposal, a change ready for
// review, a review's results, the one list for the engineer, a decision for the owner. Nothing it writes in
// prose is read as structure.
//
// Each tool's input is described once, as JSON Schema: it is what the agent's tool is shown, and `readCall`
// checks a call against the same description, so the two cannot drift apart. A call that does not fit is
// answered with what was wrong, in words the agent can act on.
import { defaults, evaluate, formulaProblem, type TradeoffSpec } from "@shiproom/tradeoff";
import type { Decision, DecisionOption } from "./project";

/** The subset of JSON Schema the tools use. */
export type Schema =
  | { type: "string"; description?: string; enum?: readonly string[]; minLength?: number; maxLength?: number }
  | { type: "number"; description?: string; minimum?: number; maximum?: number }
  | { type: "integer"; description?: string; minimum?: number; maximum?: number }
  | { type: "boolean"; description?: string }
  | { type: "array"; description?: string; items: Schema; minItems?: number; maxItems?: number }
  | { type: "object"; description?: string; properties: Record<string, Schema>; required?: readonly string[]; additionalProperties?: boolean | Schema };

/**
 * What a tool does, as the Model Context Protocol lets a server say it. Without these, a client takes a tool to
 * be destructive and to reach the outside world, and Codex asks before every call, which a read-only session
 * cannot grant. Shiproom's tools only record what the agent says in Shiproom: nothing is deleted, nothing
 * outside is reached.
 */
const RECORDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
export interface AgentTool { name: ToolName; title: string; description: string; inputSchema: Schema & { type: "object" }; annotations: typeof RECORDS & { title: string } }

const text = (description: string, maxLength = 2000, minLength = 1): Schema => ({ type: "string", description, minLength, maxLength });
const object = (properties: Record<string, Schema>, required: string[], description?: string): Schema & { type: "object" } =>
  ({ type: "object", description, properties, required, additionalProperties: false });
const list = (items: Schema, minItems: number, maxItems: number, description?: string): Schema => ({ type: "array", description, items, minItems, maxItems });

const ESTIMATE = object({
  hours: { type: "number", minimum: 0, maximum: 2000, description: "Working hours it would take to redo after other work was built on it." },
  usd: { type: "number", minimum: 0, maximum: 100000, description: "What the tokens for that rework would cost at the provider's list price, in US dollars." },
  basis: text("What would have had to be redone, in one line.", 300),
}, ["hours", "usd", "basis"], "Required for each failed check. Estimate incremental agent time and token cost if discovered after merge. State the expected work and the assumptions behind the figures.");

export const decisionFigures = list(object({
  metric: text("The quantity that changes, such as build time or monthly cost.", 100),
  value: { type: "number" },
  unit: text("The unit, including the period or workload when relevant.", 80),
  kind: { type: "string", enum: ["measured", "estimated"] },
  basis: text("For a measurement, the command, source or observation. For an estimate, the assumptions and how the number was derived.", 600),
}, ["metric", "value", "unit", "kind", "basis"]), 1, 12, "Include only figures with a basis. Use comparable metrics and units across options when possible.");


// The live tool and the catalog use the same model. Shiproom supplies the author's role from the session.
export type ImpactEstimate = Omit<TradeoffSpec, "author">;
const format: Schema = { type: "string", enum: ["money", "money-fine", "int", "dec", "pct", "ms", "days", "mb", "per-min", "min"] };
const quantity: Schema = { type: "number", minimum: -1e12, maximum: 1e12 };
const key = text("Short identifier.", 40);
const dictionary = (values: Schema): Schema => ({ type: "object", properties: {}, additionalProperties: values });
export const impactEstimateSchema = object({
  basis: text("Evidence for the estimates, including what was measured and what is assumed.", 600),
  baseline: text("Option id representing today's approach.", 40),
  focus: key, headline: list(key, 1, 12), short: dictionary(text("Short option label.", 60)),
  inputs: list(object({ id: key, label: text("Adjustable assumption, including its period.", 100), format,
    min: quantity, max: quantity, value: quantity, step: quantity,
    scale: { type: "string", enum: ["log"] }, sweep: { type: "boolean", description: "Use this input as the chart axis." }
  }, ["id", "label", "format", "min", "max", "value", "step"]), 0, 12),
  metrics: list(object({ id: key, label: text("Metric including the time period.", 100), perspective: text("Who or what is affected.", 80),
    format, better: { type: "string", enum: ["higher", "lower"] }, chart: { type: "string", enum: ["bar","line"] },
    formula: dictionary(text("Arithmetic using input ids and previous metrics. Key by option id, or use * for all options.", 350))
  }, ["id", "label", "perspective", "format", "better", "formula"]), 1, 16)
}, ["basis", "baseline", "inputs", "metrics"]);

export function impactProblem(e: ImpactEstimate, ids: string[]): string | null {
  if (!ids.includes(e.baseline)) return "The impact baseline must be an option.";
  if (ids.some(id => !/^[A-Za-z0-9_-]+$/.test(id) || id === "x" || id in Object.prototype)) return "Use simple option ids distinct from the chart axis x.";
  if (Object.keys(e.short ?? {}).some(id => !ids.includes(id))) return "Short labels must refer to options.";
  const symbols = new Set<string>();
  const validId = (id: string) => /^[A-Za-z][A-Za-z0-9_]*$/.test(id) && !(id in Object.prototype) && !symbols.has(id);
  if (e.inputs.filter(i => i.sweep).length > 1) return "Choose one sweep axis.";
  for (const i of e.inputs) {
    if (!validId(i.id)) return "Use unique input and metric identifiers beginning with a letter.";
    if (!(i.min < i.max && i.value >= i.min && i.value <= i.max && i.step > 0 && i.step <= i.max-i.min) ||
      (i.scale === "log" && i.min <= 0)) return "Check the range, default and step for " + i.id;
    symbols.add(i.id);
  }
  for (const m of e.metrics) {
    if (!validId(m.id)) return "Use unique input and metric identifiers beginning with a letter.";
    if (Object.keys(m.formula).some(id => id !== "*" && !ids.includes(id)) ||
      !ids.every(id => Object.hasOwn(m.formula, id) || Object.hasOwn(m.formula, "*"))) return "Supply a formula for each option in " + m.id;
    for (const expression of Object.values(m.formula)) {
      const problem = formulaProblem(expression, symbols);
      if (problem) return m.id + ": " + problem;
    }
    symbols.add(m.id);
  }
  const model = { ...e, author: "" };
  for (const id of ids) {
    if (Object.values(evaluate(model, id, defaults(model))).some(v => !Number.isFinite(v))) return "Every metric must have a finite value at the default assumptions.";
  }
  if ([...(e.headline ?? []), ...(e.focus ? [e.focus] : [])].some(id => !e.metrics.some(m => m.id === id))) return "Focus and headline must name metrics.";
  return null;
}

const OPTION = object({
  id: { type: "string", minLength: 1, maxLength: 40, description: "A short id, unique in this decision." },
  label: text("The option in a few words.", 120),
  detail: text("What it means, in one or two sentences.", 600),
  figures: decisionFigures,
  unknownImpact: text("What cannot yet be estimated, why, and what measurement would resolve it.", 600),
  tradeoff: text("What it costs and what it gains, in one sentence.", 400),
}, ["id", "label", "detail", "tradeoff"]);

export const TOOLS = {
  suggest_specification: {
    name: "suggest_specification", title: "Suggest a specification", annotations: { ...RECORDS, title: "Suggest a specification" },
    description: "When suggesting a new feature specification in Briefing, show an editable draft to the owner using this tool. Use the repository's Spec Kit template when present. A draft does not start work or approve scope.",
    inputSchema: object({
      requestId: text("The original Briefing request for this spec.", 120),
      title: text("A short feature title.", 150),
      body: text("Markdown sections below the feature title. Include prioritized independently testable user stories, Given/When/Then acceptance scenarios, edge cases, FR- identifiers and measurable SC- outcomes. Mark consequential unknowns for clarification.", 32000),
    }, ["title", "body"]),
  },
  propose_work: {
    name: "propose_work", title: "Propose the work", annotations: { ...RECORDS, title: "Propose the work" },
    description: "Propose the work for the owner's request, sized to it: a ticket (one task), a milestone (a few tasks that ship together) or a plan (several milestones). Nobody writes code until the owner approves it. Call it again to replace the proposal when the owner asks for changes.",
    inputSchema: object({
      shape: { type: "string", enum: ["ticket", "milestone", "plan"], description: "ticket: one task. milestone: one milestone of a few tasks. plan: several milestones." },
      title: text("What the work delivers, in a few words.", 120),
      requestId: text("Briefing message ID of the request this proposal delivers.", 120),
      specificationPath: text("Project-relative path of the selected specification, when planning from a repository specification.", 1024),
      requirements: list(object({
        id: text("Stable requirement ID, unique within this feature.", 40),
        text: text("Observable behavior the user can approve.", 350),
        sourcePath: text("Exact project-relative path in the selected planning documents for this quotation.", 1024),
        decisionIds: list(text("Answered decision ID that establishes this requirement.", 120), 1, 12),
        sourceQuote: text("Exact excerpt from the selected specification, when quoting a source.", 2000),
      }, ["id", "text"]), 1, 120),
      ownerChoice: { type: "string", enum: ["within-request", "resolved"], description: "Check the request against the spec, acceptance criteria, architecture, data handling and estimated work. Use within-request only when no consequential unresolved choice remains. For ambiguous behavior, a conflict or a material expansion, raise a decision first; after the owner answers, use resolved and link the decision through requirements[].decisionIds." },
      summary: text("What will be built and why, for the owner, in a short paragraph.", 2000),
      milestones: list(object({
        title: text("What this milestone delivers.", 120),
        tasks: list(object({
          title: text("The task in a few words.", 120),
          detail: text("What the engineer needs to know to do it: what to change, where, and how it is checked.", 4000),
          covers: list(text("ID from the proposal requirements that this task verifies.", 40), 1, 10),
          requirements: list(text("An observable acceptance criterion. Preserve any source requirement ID.", 400), 1, 10),
          minutes: { type: "number", minimum: 1, maximum: 525600, description: "Elapsed CLI minutes from task start through merge, including tests, shared resource queues and review rounds. Count parallel reviews once. Exclude owner waits. Agents can work continuously, including nights, weekends and holidays." },
          engineer: { type: "string", maxLength: 120, description: "The title of the engineer on the team who does it. Left out, the first engineer." },
        }, ["title", "detail", "minutes"]), 1, 20),
      }, ["title", "tasks"]), 1, 12),
    }, ["shape", "title", "summary", "milestones", "ownerChoice"]),
  },
  submit_for_review: {
    name: "submit_for_review", title: "Submit for review", annotations: { ...RECORDS, title: "Submit for review" },
    description: "Hand your change to the reviewers when the task is done, or when you have answered every item on the list you were sent. Shiproom commits everything you changed in this worktree with your message; do not commit yourself.",
    inputSchema: object({
      message: text("The commit message: one line of what changed, up to 72 characters, then a blank line and more if needed.", 4000),
      summary: text("What you did, for the reviewers and the owner, in a few sentences.", 2000),
      answers: list(object({
        item: { type: "integer", minimum: 1, maximum: 200, description: "The item's number on the list you were sent." },
        fixed: { type: "boolean" },
        why: text("Why it is not fixed, when it is not.", 1000, 0),
      }, ["item", "fixed"]), 0, 200, "When you are answering a list: every item on it, fixed or the reason it is not."),
    }, ["message", "summary"]),
  },
  estimate_catches: {
    name: "estimate_catches", title: "Estimate rework", annotations: { ...RECORDS, title: "Estimate rework" },
    description: "Record the Project Lead’s estimate of incremental AI-agent rework and token cost for catches missing an estimate.",
    inputSchema: object({ items: list(object({ id: text("Catch ID supplied by Shiproom.", 300), later: ESTIMATE }, ["id", "later"]), 1, 12) }, ["items"]),
  },
  report_requirement: {
    name: "report_requirement", title: "Verify the assembled feature", annotations: { ...RECORDS, title: "Verify the assembled feature" },
    description: "Report the independent behavior check for the assigned requirement on the assembled project revision.",
    inputSchema: object({
      run: text("Verification run ID exactly as assigned.", 120),
      sha: text("Full commit ID supplied with the assignment.", 64),
      status: { type: "string", enum: ["verified", "failed", "unverified"] },
      evidence: text("What you ran and observed, or exactly what prevented verification.", 4000),
    }, ["run", "sha", "status", "evidence"]),
  },
  report_review: {
    name: "report_review", title: "Report the review", annotations: { ...RECORDS, title: "Report the review" },
    description: "Report your review once you have checked the change against every item on your checklist. Call it once, with every check.",
    inputSchema: object({
      task: { type: "string", minLength: 1, maxLength: 20, description: "The task's number, as Shiproom gave it (1.2)." },
      checks: list(object({
        check: text("The checklist item, exactly as it was given to you.", 400),
        met: { type: "boolean" },
        why: text("What you inspected or ran and what you observed. If the check failed, describe the mismatch specifically enough to fix it.", 2000),
        where: { type: "string", maxLength: 300, description: "Where in the change, as path:line." },
        later: ESTIMATE,
      }, ["check", "met", "why"]), 1, 60),
    }, ["task", "checks"]),
  },
  settle_list: {
    name: "settle_list", title: "Settle the list", annotations: { ...RECORDS, title: "Settle the list" },
    description: "Turn the round's not-met items into the one list the engineer receives: merge items that share a cause, and where two reviewers ask for opposite things, settle it inside the approved plan and say how.",
    inputSchema: object({
      task: { type: "string", minLength: 1, maxLength: 20, description: "The task's number, as Shiproom gave it (1.2)." },
      items: list(object({
        text: text("What the engineer must do.", 2000),
        where: { type: "string", maxLength: 300, description: "Where in the change, as path:line." },
        from: list({ type: "string", minLength: 1, maxLength: 120 }, 1, 10, "The titles of the reviewers whose items this is."),
        checks: list({ type: "string", minLength: 1, maxLength: 400 }, 1, 20, "The checklist items it answers, as the reviewers gave them."),
        how: { type: "string", enum: ["single", "merged", "settled"], description: "single: one reviewer's item. merged: the same cause found by more than one. settled: opposite asks, settled by your ruling." },
        ruling: text("How you settled it, when how is settled.", 1000, 0),
      }, ["text", "from", "checks", "how"]), 1, 100),
    }, ["task", "items"]),
  },
  raise_decision: {
    name: "raise_decision", title: "Raise a decision", annotations: { ...RECORDS, title: "Raise a decision" },
    description: "Present a consequential choice the owner needs to make, including during discovery or review before a plan exists: two to four options with what each costs, and your recommendation. Use it only when the owner is really needed.",
    inputSchema: object({
      amendment: object({
        id: text("Existing requirement ID to revise after approval.", 40),
        before: text("Current approved wording exactly.", 350),
        after: text("Proposed replacement wording.", 350),
        accept: text("The option ID which adopts this amendment.", 40),
      }, ["id", "before", "after", "accept"]),
      kind: { type: "string", enum: ["clarification", "architecture", "scope", "product", "deadline", "security", "review"] },
      title: text("The decision in a few words.", 120),
      question: text("The question the owner answers.", 400),
      context: text("What the owner needs to know to answer it.", 3000),
      options: list(OPTION, 2, 4),
      impact: impactEstimateSchema,
      recommended: { type: "string", minLength: 1, maxLength: 40, description: "The id of the option you recommend." },
      task: { type: "string", maxLength: 20, description: "The task it holds up, by its number." },
    }, ["kind", "title", "question", "context", "options", "recommended"]),
  },
} satisfies Record<string, AgentTool>;

export type ToolName = "suggest_specification" | "report_requirement" | "estimate_catches" | "propose_work" | "submit_for_review" | "report_review" | "settle_list" | "raise_decision";

export interface Estimated { hours: number; usd: number; basis: string }
export interface ToolInput {
  suggest_specification: { requestId?: string; title: string; body: string };
  report_requirement: { run: string; sha: string; status: "verified" | "failed" | "unverified"; evidence: string };
  estimate_catches: { items: { id: string; later: Estimated }[] };
  propose_work: {
    ownerChoice: "within-request" | "resolved"; shape: "ticket" | "milestone" | "plan"; title: string; summary: string; requestId?: string; specificationPath?: string; requirements?: import("./project").PlanRequirement[];
    milestones: { title: string; tasks: { title: string; detail: string; covers?: string[]; requirements?: string[]; minutes: number; engineer?: string }[] }[];
  };
  submit_for_review: { message: string; summary: string; answers?: { item: number; fixed: boolean; why?: string }[] };
  report_review: { task: string; checks: { check: string; met: boolean; why: string; where?: string; later?: Estimated }[] };
  settle_list: { task: string; items: { text: string; where?: string; from: string[]; checks: string[]; how: "single" | "merged" | "settled"; ruling?: string }[] };
  raise_decision: {
    amendment?: import("./project").RequirementAmendment; kind: Decision["kind"]; title: string; question: string; context: string; recommended: string; task?: string;
    options: DecisionOption[]; impact?: ImpactEstimate;
  };
}
export type ToolCall = { [N in ToolName]: { name: N; input: ToolInput[N] } }[ToolName];

/** Where a value does not fit its schema, in words, or null when it fits. `at` names the field for the agent. */
export function misfit(schema: Schema, value: unknown, at = "input"): string | null {
  switch (schema.type) {
    case "string":
      if (typeof value !== "string") return `${at} must be text.`;
      if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of: ${schema.enum.join(", ")}.`;
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) return `${at} must not be empty.`;
      if (schema.maxLength !== undefined && value.length > schema.maxLength) return `${at} is ${value.length} characters; at most ${schema.maxLength}.`;
      return null;
    case "number":
    case "integer":
      if (typeof value !== "number" || !Number.isFinite(value)) return `${at} must be a number.`;
      if (schema.type === "integer" && !Number.isInteger(value)) return `${at} must be a whole number.`;
      if (schema.minimum !== undefined && value < schema.minimum) return `${at} must be at least ${schema.minimum}.`;
      if (schema.maximum !== undefined && value > schema.maximum) return `${at} must be at most ${schema.maximum}.`;
      return null;
    case "boolean":
      return typeof value === "boolean" ? null : `${at} must be true or false.`;
    case "array": {
      if (!Array.isArray(value)) return `${at} must be a list.`;
      if (schema.minItems !== undefined && value.length < schema.minItems) return `${at} needs at least ${schema.minItems} item${schema.minItems === 1 ? "" : "s"}.`;
      if (schema.maxItems !== undefined && value.length > schema.maxItems) return `${at} has ${value.length} items; at most ${schema.maxItems}.`;
      for (let i = 0; i < value.length; i++) { const wrong = misfit(schema.items, value[i], `${at}[${i}]`); if (wrong) return wrong; }
      return null;
    }
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return `${at} must be an object.`;
      const o = value as Record<string, unknown>;
      for (const key of schema.required ?? []) if (o[key] === undefined || o[key] === null) return `${at}.${key} is missing.`;
      for (const [key, v] of Object.entries(o)) {
        const field = Object.hasOwn(schema.properties, key) ? schema.properties[key] :
          typeof schema.additionalProperties === "object" ? schema.additionalProperties : undefined;
        if (!field) { if (schema.additionalProperties === false) return `${at}.${key} is not a field of this tool.`; continue; }
        if (v === undefined || v === null) {
          if (typeof schema.additionalProperties === "object") return `${at}.${key} is missing.`;
          continue;
        }
        const wrong = misfit(field, v, `${at}.${key}`);
        if (wrong) return wrong;
      }
      return null;
    }
  }
}

// What the schema cannot say: rules across fields.
function rules(call: ToolCall): string | null {
  switch (call.name) {
    case "suggest_specification":
    case "report_requirement":
    case "estimate_catches": return null;
    case "propose_work": {
      if (call.input.ownerChoice === "resolved" && !call.input.requirements?.some(r => r.decisionIds?.length)) return "Link the answered owner decision to the requirement it establishes.";
      const { shape, milestones, requirements = [] } = call.input;
      const ids = new Set(requirements.map(r => r.id));
      if (ids.size !== requirements.length) return "Use a distinct ID for each requirement.";
      for (const task of milestones.flatMap(m => m.tasks)) {
        if (task.covers?.some(id => !ids.has(id))) return "A task references an unknown requirement ID.";
        if (task.covers && task.requirements) return "Use covers for mapped requirements or requirements for standalone checks.";
      }
      if (shape === "ticket" && (milestones.length !== 1 || milestones[0].tasks.length !== 1)) return "A ticket is one milestone with one task. Use shape milestone for more tasks.";
      if (shape === "milestone" && milestones.length !== 1) return "A milestone is one milestone. Use shape plan for several.";
      if (milestones.some(ms => ms.tasks.some(t => !t.covers?.length && !t.requirements?.length))) return "Give each task an observable acceptance criterion, or link the requirement it covers.";
      const tasks = milestones.reduce((n, m) => n + m.tasks.length, 0);
      if (tasks > 40) return `The proposal has ${tasks} tasks; at most 40. Propose the first part, and the rest once it lands.`;
      return null;
    }
    case "submit_for_review":
      return call.input.message.split("\n")[0].trim().length > 100 ? "The first line of the commit message must be at most 100 characters." : null;
    case "report_review": {
      const seen = new Set<string>();
      for (const c of call.input.checks) {
        if (seen.has(c.check)) return `"${c.check}" is reported twice.`;
        seen.add(c.check);
        if (!c.met && !c.later) return `Include later.hours, later.usd and later.basis for the failed check "${c.check}". Explain the assumptions behind your estimate.`;
      }
      return null;
    }
    case "settle_list": {
      const unruled = call.input.items.find((i) => i.how === "settled" && !i.ruling?.trim());
      return unruled ? `Say how you settled "${unruled.text.slice(0, 80)}" in its ruling.` : null;
    }
    case "raise_decision": {
      const amendment = call.input.amendment;
      if (amendment && (call.input.kind !== "scope" || amendment.before === amendment.after || !call.input.options.some(o => o.id === amendment.accept))) return "A requirement revision must be a scope decision with changed wording and an explicit acceptance option.";
      const ids = call.input.options.map((o) => o.id);
      if (new Set(ids).size !== ids.length) return "Each option needs its own id.";
      if (call.input.impact) { const wrong = impactProblem(call.input.impact, ids); if (wrong) return wrong; }
      if (!ids.includes(call.input.recommended)) return `recommended must be one of the option ids: ${ids.join(", ")}.`;
      if (["architecture", "scope", "security", "deadline"].includes(call.input.kind) && !call.input.impact &&
          call.input.options.some(o => !o.figures?.length && !o.unknownImpact)) return "For every option, give figures with a basis or explain the unknown impact and how to measure it.";
      return null;
    }
  }
}

/** A call checked against its tool: the call, or what is wrong with it in words the agent can act on. */
export function readCall(name: string, input: unknown): { call: ToolCall } | { wrong: string } {
  if (!Object.hasOwn(TOOLS, name)) return { wrong: `There is no tool called ${name}.` };
  const tool = TOOLS[name as ToolName];
  const wrong = misfit(tool.inputSchema, input ?? {});
  if (wrong) return { wrong };
  const call = { name, input: trimmed(input) } as ToolCall;
  const broken = rules(call);
  return broken ? { wrong: broken } : { call };
}

// Text with the space around it taken off; fields the schema does not know are already refused.
function trimmed(x: unknown): unknown {
  if (typeof x === "string") return x.trim();
  if (Array.isArray(x)) return x.map(trimmed);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, trimmed(v)]));
  return x;
}
