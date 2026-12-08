// The sample projects' "what changed" records. In the real app these come from the agents' own evidence
// (simulator screenshots, recordings), the repository's diff and the decision records.
import type { ChangeRecord } from "@shiproom/protocol";
import type { TradeoffMetric, TradeoffSpec } from "@shiproom/tradeoff";
// Measured before/after numbers use the trade-off format: two options, no assumptions.
const measured = (metrics: TradeoffMetric[]): TradeoffSpec => ({ author: "", basis: "", baseline: "before", inputs: [], metrics });

export const lumenChanges: ChangeRecord[] = [
  {
    id: "ch-ui-home", kind: "ui", title: "Home shows the next lesson, not a grid",
    summary: "A 6-year-old now sees one big “Continue” card instead of choosing from 12 tiles.",
    agent: "Full-Stack Engineer", agentKind: "implementor", agentId: "implementor", model: "fable-5.2",
    task: "2.2 Lesson picker · UX follow-up", branch: "shiproom/2.2-next-lesson", worktree: "~/.shiproom/worktrees/lumen/2.2-next-lesson",
    status: "in review", reviewedBy: ["UI/UX Specialist ✓", "QA Specialist ✓"], time: "14:02",
    before: { type: "phone", screen: "home-grid", caption: "12 lesson tiles, no clear next step" },
    after: { type: "phone", screen: "home-next", caption: "One “Continue” card, other lessons below" },
    measured: measured([
      { id: "m0", label: "Taps to start reading", perspective: "User experience", format: "int", better: "lower", formula: { before: "3", after: "1" } },
      { id: "m1", label: "Largest tap target (pt)", perspective: "User experience", format: "int", better: "higher", formula: { before: "96", after: "320" } },
      { id: "m2", label: "Lines of code", perspective: "Long term", format: "int", better: "lower", formula: { before: "412", after: "399" } },
    ]),
  },
  {
    id: "ch-flow-open", kind: "flow", title: "Starting a lesson takes 2 steps instead of 4",
    summary: "The lesson detail screen was removed; the reader opens straight from Home.",
    agent: "Full-Stack Engineer", agentKind: "implementor", agentId: "implementor", model: "fable-5.2",
    task: "2.2 Lesson picker · UX follow-up", branch: "shiproom/2.2-next-lesson", worktree: "~/.shiproom/worktrees/lumen/2.2-next-lesson",
    status: "in review", reviewedBy: ["UI/UX Specialist ✓"], time: "14:02",
    before: { type: "mermaid", caption: "4 screens", source: `flowchart TB\n  A[Home] --> B[Lesson grid]:::removed --> C[Lesson detail]:::removed --> D[Reader]` },
    after: { type: "mermaid", caption: "2 screens", source: `flowchart TB\n  A[Home] --> B[Continue card]:::added --> D[Reader]` },
    measured: measured([
      { id: "m0", label: "Screens to reach reading", perspective: "User experience", format: "int", better: "lower", formula: { before: "4", after: "2" } },
      { id: "m1", label: "Median time to first word (simulator)", perspective: "Performance", format: "ms", better: "lower", formula: { before: "6800", after: "2100" } },
    ]),
  },
  {
    id: "ch-arch-narration", kind: "architecture", title: "Narration from recorded audio, not on-device speech",
    summary: "Each lesson ships an audio file and word timings. Highlighting follows the audio, so it can't drift.",
    agent: "Architect", agentKind: "lead", agentId: "lead", model: "astra-6.2",
    task: "2.3 Narration audio pipeline", branch: "shiproom/2.3-narration", worktree: "~/.shiproom/worktrees/lumen/2.3-narration",
    status: "decided", reviewedBy: ["You approved yesterday 17:40", "Architect ✓"], time: "Yesterday", adr: "ADR 0006",
    before: { type: "mermaid", caption: "Speech generated on the phone", source: `flowchart TB\n  A["Lesson text<br/><small>JSON</small>"] --> B["On-device speech<br/><small>AVSpeechSynthesizer</small>"]:::removed --> C["Timer highlighting<br/><small>setInterval 250 ms</small>"]:::removed --> D[Reader screen]` },
    after: { type: "mermaid", caption: "Recorded audio with word timings", source: `flowchart TB\n  A["Lesson pack<br/><small>text + audio.m4a + timings.json</small>"]:::changed --> B["Audio player<br/><small>expo-av</small>"]:::added --> C["Audio-clock highlighting<br/><small>useWordClock()</small>"]:::added --> D[Reader screen]` },
    measured: measured([
      { id: "m0", label: "Voice quality, pilot rating 1–5", perspective: "User experience", format: "dec", better: "higher", formula: { before: "2.1", after: "4.6" } },
      { id: "m1", label: "Lesson pack size", perspective: "Cost", format: "mb", better: "lower", formula: { before: "0.014", after: "2.1" } },
    ]),
  },
  {
    id: "ch-behaviour-sync", kind: "behaviour", title: "Highlighted word stays on the spoken word",
    summary: "Before, the highlight fell behind the voice by up to a quarter of a second after a few minutes.",
    agent: "Full-Stack Engineer", agentKind: "implementor", agentId: "implementor", model: "fable-5.2",
    task: "2.4 Word-by-word highlighting", branch: "shiproom/2.4-word-highlight", worktree: "~/.shiproom/worktrees/lumen/2.4-word-highlight",
    status: "in progress", reviewedBy: ["Tests: 24 passed", "UI/UX Specialist: waiting for recording"], time: "14:31",
    before: { type: "phone", screen: "reader-drift", caption: "Highlight lags: voice says “fox”, screen shows “brown”" },
    after: { type: "phone", screen: "reader-sync", caption: "Highlight on the word being spoken" },
    measured: measured([
      { id: "m0", label: "Highlight drift after 3 min", perspective: "Performance", format: "ms", better: "lower", formula: { before: "220", after: "40" } },
      { id: "m1", label: "Tests", perspective: "Long term", format: "int", better: "higher", formula: { before: "16", after: "24" } },
    ]),
  },
];

export const atlasChanges: ChangeRecord[] = [
  {
    id: "ch-atlas-arch", kind: "architecture", title: "Billing calls go through v2 with shadow comparison",
    summary: "Every request is served by v2 and replayed against v1; any difference is logged before cutover.",
    agent: "Full-Stack Engineer", agentKind: "implementor", agentId: "implementor", model: "sonnet-5.5",
    task: "1.2 Shadow-test against production replays", branch: "shiproom/shadow-compare", worktree: "~/.shiproom/worktrees/atlas/shadow-compare",
    status: "merged", reviewedBy: ["QA Specialist ✓"], time: "Yesterday",
    before: { type: "mermaid", caption: "v1 only", source: `flowchart TB\n  A[Clients] --> B["REST v1<br/><small>monolith</small>"] --> C[(Billing DB)]` },
    after: { type: "mermaid", caption: "v2 with v1 shadow", source: `flowchart TB\n  A[Clients] --> B["REST v2<br/><small>billing-api</small>"]:::added --> C[(Billing DB)]\n  B -. replay .-> S["Shadow compare<br/><small>logs any difference</small>"]:::added -.-> V[REST v1]` },
    measured: measured([
      { id: "m0", label: "Endpoints on v2 (of 22)", perspective: "Growth", format: "int", better: "higher", formula: { before: "0", after: "18" } },
      { id: "m1", label: "Differences found in 48 h", perspective: "User experience", format: "int", better: "lower", formula: { before: "NaN", after: "0" } },
    ]),
  },
  {
    id: "ch-atlas-backfill", kind: "behaviour", title: "Backfill commits in batches of 500",
    summary: "Per-row commits were the cause of the slowdown the Architect found.",
    agent: "Full-Stack Engineer", agentKind: "implementor", agentId: "implementor", model: "sonnet-5.5",
    task: "2.1 Webhook backfill", branch: "shiproom/backfill-batch", worktree: "~/.shiproom/worktrees/atlas/backfill-batch",
    status: "in progress", reviewedBy: ["Tests: 41 passed"], time: "14:05",
    before: { type: "mermaid", caption: "One commit per row", source: `flowchart TB\n  A[Read row] --> B[Transform] --> C[Commit]:::removed --> A` },
    after: { type: "mermaid", caption: "Commit every 500 rows", source: `flowchart TB\n  A[Read 500 rows]:::added --> B[Transform] --> C[Commit batch]:::added --> A` },
    measured: measured([
      { id: "m0", label: "Backfill rows per second", perspective: "Performance", format: "int", better: "higher", formula: { before: "1900", after: "11400" } },
      { id: "m1", label: "Backfill late against Dec 4", perspective: "Time", format: "days", better: "lower", formula: { before: "2", after: "0" } },
    ]),
  },
];
