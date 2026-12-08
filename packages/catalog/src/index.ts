// The catalog: the display components an agent's content is drawn with. An agent sends data (a trade-off
// model, Mermaid source, a diff, terminal lines, text) and one of these draws it; none of them knows
// where the data came from or what happens when a link is opened.
export { CodeDiff } from "./CodeDiff";
export { toUnified, type DiffFile, type DiffLine, type DiffNote } from "./unified";
export { Diagram, classDefs } from "./Diagram";
export { Prose, ProseOpener, type Opener } from "./Prose";
export { OpenLink, Rich, type OnLink } from "./Rich";
export { TradeoffModel } from "./Tradeoff";
export { XTerm, type TermLine } from "./XTerm";
