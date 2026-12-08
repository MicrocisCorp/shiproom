// The watch-only picture of a project's git repository: its commits, and where each agent's worktree is.
// Shiproom never writes to it.

export interface Commit { sha: string; message: string; author: string; time: string; add: number; del: number }

export const worktreeOf = (project: string, branch: string) => `~/.shiproom/worktrees/${project}/${branch.replace(/^shiproom\//, "")}`;
