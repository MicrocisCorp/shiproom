// Where a project stands while it is only a conversation with the Project Lead: real agents, and nothing
// planned yet. The scripted projects never are in this state for long: there a first message becomes a plan.
import type { MissionState } from "@shiproom/protocol";

export type Talking = "answering" | "quiet";
export function talking(m: MissionState, scripted: boolean): Talking | null {
  if (scripted || m.phase !== "ready") return null;
  return m.team.some((r) => r.kind === "orchestrator" && r.status === "working") ? "answering" : "quiet";
}
// Where there is no team to plan anything, a quiet project has nothing to say about a plan.
export const talkingWord = (t: Talking, runsTeam: boolean) => (t === "answering" ? "The Project Lead is answering" : runsTeam ? "Nothing planned yet" : "Idle");
