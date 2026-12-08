// SCRIPT: everything here stands in for an agent's judgement. In the real app the Project Lead and the
// Architect read the request and the code, decide what it is, write the tasks, the estimate and their own
// words; Shiproom only shows it (decision 0). Nothing in this file survives the first real adapter.
import type { Decision, Milestone, MissionState, Shape, WorkEstimate } from "@shiproom/protocol";

export function shapeOf(text: string, fresh: boolean): Shape {
  if (fresh || text.length > 220 || /\b(app|product|platform|mvp|from scratch|rewrite|migrat\w+|redesign)\b/i.test(text)) return "plan";
  return text.length > 90 || /,| and /.test(text) ? "milestone" : "ticket";
}
export const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
export const sentence = (s: string) => s.trim().replace(/[.!?]+$/, "").replace(/^\w/, (c) => c.toUpperCase());
const titleOf = (goal: string) => sentence(goal.split(/[.:;!?]/)[0].replace(/^(please )?(add|build|make|create)( an?| the)? /i, "").split(" ").slice(0, 6).join(" "));
const ESTIMATE: Record<Shape, WorkEstimate & { days: number }> = {
  ticket: { days: 2, finish: "Nov 29", span: "about 2 days" },
  milestone: { days: 7, finish: "Dec 4", span: "about a week" },
  plan: { days: 21, finish: "Dec 18", span: "about 3 weeks" },
};
export const estimateOf = (shape: Shape) => ESTIMATE[shape];

export function draft(shape: Shape, goal: string, engineer: string): Milestone[] {
  if (shape === "ticket") return [{ id: "m1", title: titleOf(goal), due: ESTIMATE.ticket.finish, state: "todo", tasks: [{ id: "1.1", title: sentence(goal), owner: engineer, state: "todo" }] }];
  if (shape === "milestone") {
    // The parts of the request, as the owner listed them: what follows a colon, split on commas and "and".
    const parts = (goal.includes(":") ? goal.slice(goal.indexOf(":") + 1) : goal).split(/,\s*(?:and\s+)?|\s+and\s+/).map(sentence).filter(Boolean);
    return [{ id: "m1", title: titleOf(goal), due: ESTIMATE.milestone.finish, state: "todo", tasks: parts.map((title, i) => ({ id: `1.${i + 1}`, title, owner: engineer, state: "todo" as const })) }];
  }
  return [
    { id: "m1", title: "Foundations", due: "Week 1", state: "todo", tasks: [
      { id: "1.1", title: "Project setup, CI and design tokens", owner: engineer, state: "todo" },
      { id: "1.2", title: "Data model and storage", owner: engineer, state: "todo" },
    ] },
    { id: "m2", title: "Core experience", due: "Week 2", state: "todo", tasks: [
      { id: "2.1", title: `Main flow: ${titleOf(goal).toLowerCase()}`, owner: engineer, state: "todo" },
      { id: "2.2", title: "Empty, loading and error states", owner: engineer, state: "todo" },
      { id: "2.3", title: "Sign-in and settings", owner: engineer, state: "todo" },
    ] },
    { id: "m3", title: "Quality & release", due: "Week 3", state: "todo", tasks: [
      { id: "3.1", title: "Accessibility and performance pass", owner: "Reviewers", state: "todo" },
      { id: "3.2", title: "Beta build and release notes", owner: engineer, state: "todo" },
    ] },
  ];
}

// What the Project Lead says back to a message that is neither a request nor a change.
export function replyTo(text: string, m: MissionState) {
  const asksHowThingsAreGoing = text.split(/[\r\n\u2028\u2029]/).some(line => {
    const how = line.search(/how/i);
    return how >= 0 && /going/i.test(line.slice(how + 3));
  });
  if (asksHowThingsAreGoing || /status|progress|where are we|deadline/i.test(text)) return `We're **${Math.round(m.meta.progress * 100)}%** through the plan and projected to finish **${m.meta.projected}** against your **${m.meta.deadline}** deadline. ${m.decisions.filter((d) => !m.answers[d.id]).length} decision(s) are waiting on you.`;
  if (/pause|stop/i.test(text)) return "I can pause the whole team with **Pause team** at the top, or a single agent from the Agents tab. Nothing is lost either way.";
  return "Got it. I've routed that to the right agent and logged it. I'll come back to you here if it needs a decision.";
}

// What the Project Lead answers when the owner asks about a decision before taking it.
export function replyFor(d: Decision, text: string) {
  const rec = d.options.find((o) => o.id === d.recommended)!;
  if (/why|reason/i.test(text)) return `${d.raisedBy} recommends “${rec.label}” because: ${rec.tradeoff} The other options either cost more later or delay the goal.`;
  if (/cost|time|deadline|late/i.test(text)) return `The Architect's estimate: “${rec.label}” keeps the projected finish inside your deadline. ${rec.tradeoff}`;
  return `Good question. I asked ${d.raisedBy} and the Architect. Short answer: “${rec.label}” is still the safest choice for the goal. ${rec.tradeoff} If you'd like a different option, pick it and I'll pass your reasoning to the team.`;
}
