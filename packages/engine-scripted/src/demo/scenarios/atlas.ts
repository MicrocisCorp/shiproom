import type { Decision } from "@shiproom/protocol";

export const atlasDecisions: Decision[] = [
  {
    id: "a1", kind: "deadline", title: "Deadline for the v2 migration", question: "The migration is projected 2 days late. What should give?",
    context: "Billing customers are already on v2 through shadow traffic. Only the historical webhook backfill is behind; new webhooks already flow through v2.",
    options: [
      { id: "cut", label: "Ship Dec 4, backfill after", detail: "Cut over on time; finish the historical backfill by Dec 8 in the background.", tradeoff: "On time. Old webhook history is incomplete for 4 days." },
      { id: "move", label: "Move the deadline to Dec 6", detail: "Finish everything before cutting over.", tradeoff: "Clean cutover. Two days later than promised." },
      { id: "add", label: "Add a second engineer", detail: "Another agent takes the last 4 endpoints in parallel.", tradeoff: "May hold Dec 4. Uses about 20% more of your Claude window." },
    ],
    recommended: "cut", raisedBy: "Architect", blocks: "The cutover plan. Endpoint work continues.", waiting: "18 min", time: "13:52", urgent: true,
    model: {
      author: "Architect", basis: "backfill throughput from staging and the support log", baseline: "move", focus: "gap", headline: ["late", "gap", "affected", "usage"],
      short: { cut: "Cut over Dec 4", move: "Move to Dec 6", add: "Second engineer" },
      inputs: [
        { id: "speed", label: "Backfill speed (rows per second)", value: 1900, min: 500, max: 20000, step: 100, format: "int", sweep: true },
        { id: "rows", label: "Rows left to backfill (millions)", value: 120, min: 10, max: 400, step: 5, format: "int" },
        { id: "hours", label: "Off-peak hours per day for the backfill", value: 8, min: 2, max: 24, step: 1, format: "int" },
        { id: "customers", label: "Billing customers", value: 4200, min: 500, max: 50000, step: 100, format: "int", scale: "log" },
        { id: "lookup", label: "Customers who look at old webhooks in a week", value: 6, min: 0, max: 40, step: 1, format: "pct" },
      ],
      metrics: [
        { id: "late", label: "Late against Dec 4", perspective: "Time", format: "days", better: "lower", formula: { cut: "0", move: "2", add: "0.5" } },
        { id: "gap", label: "Old webhook history incomplete", perspective: "User experience", format: "days", better: "lower", formula: { cut: "rows * 1000000 / (speed * 3600 * hours)", move: "0", add: "0" } },
        { id: "affected", label: "Customers who may notice a gap", perspective: "Growth", format: "int", better: "lower", formula: { cut: "customers * lookup / 100 * min(1, gap / 7)", move: "0", add: "0" } },
        { id: "usage", label: "Claude window used by this project", perspective: "Cost", format: "pct", better: "lower", formula: { cut: "41", move: "44", add: "61" } },
        { id: "redo", label: "Re-checking history after cutover", perspective: "Long term", format: "days", better: "lower", formula: { cut: "0.5", move: "0", add: "0" } },
      ],
    },
  },
];
