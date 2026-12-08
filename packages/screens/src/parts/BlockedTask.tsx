import type { PlanTask } from "@shiproom/protocol";
import { OctagonX, RotateCcw } from "lucide-react";
import { useStore } from "../state/store";
import { ModelSwitch } from "./ModelSwitch";

export function BlockedTask({ task }: { task: PlanTask }) {
  const { mission, dispatch, state } = useStore();
  const reviewers = mission.team.filter(role => task.pendingReviewers?.includes(role.id));
  return <section className="task-blocker">
    <h3 className="flex items-center gap-2 text-sm font-semibold text-risk"><OctagonX size={15} />Task {task.id} blocked</h3>
    <p className="text-xs leading-5 text-fg-2">{task.note}</p>
    {reviewers.map(role => <div key={role.id} className="flex flex-wrap items-center gap-2 text-xs">
      <span>{role.title}</span><ModelSwitch role={role} compact />
    </div>)}
    {state.runsTeam && <button className="btn sm" disabled={mission.paused} onClick={() => dispatch({ type: "retry-task", task: task.id })}>
      <RotateCcw size={13} />{mission.paused ? "Resume team to retry" : reviewers.length ? "Retry pending reviews" : "Resume task"}
    </button>}
  </section>;
}
