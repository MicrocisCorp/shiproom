import type { PlanTask } from "@shiproom/protocol";
import { OctagonX, RotateCcw } from "lucide-react";
import { useStore } from "../state/store";
import { ModelSwitch } from "./ModelSwitch";

// Saved blocker notes can still refer to the former Plan action.
export function blockedTaskNote(task: PlanTask) {
  return task.note
    ?.replace("Try it again from the plan", "Resume the task from the plan")
    .replace(", try it again from the plan.", ", resume the task from the plan.")
    .replace(`Try ${task.id} again from the plan to carry on where it stopped.`, "Resume the task from the plan to continue where it stopped.");
}

export function ResumeTaskButton({ task }: { task: PlanTask }) {
  const { mission, dispatch, state, toast } = useStore();
  if (!state.runsTeam) return null;
  const label = mission.paused ? `Resume team to continue task ${task.id}` : `Resume task ${task.id}`;
  const help = mission.paused ? "Resume this session’s team and its eligible tasks." : task.pendingReviewers?.length ? `Resume pending reviews for task ${task.id}` : label;
  function resume() {
    if (mission.paused) {
      dispatch({ type: "pause-team", paused: false });
      toast("Resuming team…", "resume");
    } else {
      dispatch({ type: "retry-task", task: task.id });
      toast(`Resuming task ${task.id}…`, "resume");
    }
  }
  return <button type="button" className="btn sm" aria-label={label} title={help} onClick={resume}>
    <RotateCcw size={12} aria-hidden />{mission.paused ? "Resume team" : "Resume"}
  </button>;
}

export function BlockedTask({ task }: { task: PlanTask }) {
  const { mission } = useStore();
  const reviewers = mission.team.filter(role => task.pendingReviewers?.includes(role.id));
  return <section className="task-blocker">
    <h3 className="flex items-center gap-2 text-sm font-semibold text-risk"><OctagonX size={15} />Task {task.id} blocked</h3>
    <p className="text-xs leading-5 text-fg-2">{blockedTaskNote(task)}</p>
    {reviewers.map(role => <div key={role.id} className="flex flex-wrap items-center gap-2 text-xs">
      <span>{role.title}</span><ModelSwitch role={role} compact />
    </div>)}
    <ResumeTaskButton task={task} />
  </section>;
}
