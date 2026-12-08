import { createScriptedEngine } from "../../packages/engine-scripted/src/index";

const [, , project = "atlas", id = "a1", option] = process.argv;
const engine = createScriptedEngine({ demo: true });
const mission = () => engine.snapshot().missions.find(item => item.meta.id === project);
const decision = mission()?.decisions.find(item => item.id === id);
if (!decision) throw new Error("Choose a project and decision from " + engine.snapshot().missions.flatMap(
  item => item.decisions.map(d => item.meta.id + " " + d.id)
).join(", "));
console.log(decision.title, "\n" + decision.question, "\n" + decision.context);
for (const choice of decision.options) console.log(choice.id, "—", choice.label, "\n ", choice.detail, choice.tradeoff);
console.log("Recommended:", decision.recommended);
if (option) {
  if (!decision.options.some(item => item.id === option)) throw new Error("Unknown option: " + option);
  engine.send({ type: "decide", project, id, option });
  const record = mission()?.history.find(item => item.decisionId === id);
  if (!record) throw new Error("The decision did not produce a history entry");
  console.log("Project history:", record.title, "\n" + record.summary);
}
