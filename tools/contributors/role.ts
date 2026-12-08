import { library, instructionsFor } from "../../packages/role-packs/src/index";
import { validatePacks } from "../../packages/role-packs/src/validate";

validatePacks(library);
const [, , id = "ux", task = "Review keyboard navigation in the decision picker."] = process.argv;
const pack = library.find(item => item.id === id);
if (!pack) throw new Error("Choose a role ID from " + library.map(item => item.id).join(", "));
console.log("Sample task:", task, "\n");
console.log(instructionsFor(pack, {
  project: "Contributor preview", repo: "./sample-project", fresh: false,
  permission: "read", teamRunning: false, teammates: [],
}));
