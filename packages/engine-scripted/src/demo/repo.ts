// The sample projects' commits. In the real app these are read straight from git.
import type { Commit } from "@shiproom/protocol";

// Commits on each agent branch when the app opens (newest first). Fixes pushed later are added to the project's branchLog.
export const branchCommits: Record<string, Commit[]> = {
  "shiproom/2.3-narration": [
    { sha: "b7d0f13", message: "Add load tests for missing timings and bad lesson ids", author: "Full-Stack Engineer", time: "13:44", add: 64, del: 0 },
    { sha: "5a2e8c0", message: "Play narration from recorded audio with word timings", author: "Full-Stack Engineer", time: "13:20", add: 84, del: 6 },
  ],
  "shiproom/2.4-word-highlight": [
    { sha: "9c33e70", message: "Drive highlighting from the audio clock", author: "Full-Stack Engineer", time: "14:33", add: 79, del: 18 },
    { sha: "2f81b5d", message: "Add word clock tests (24 passing)", author: "Full-Stack Engineer", time: "14:12", add: 64, del: 0 },
  ],
  "shiproom/2.2-next-lesson": [
    { sha: "d0a4417", message: "Home shows one Continue card; remove lesson detail screen", author: "Full-Stack Engineer", time: "14:02", add: 85, del: 40 },
  ],
  "shiproom/backfill-batch": [
    { sha: "71be2c9", message: "Commit backfill in batches of 500", author: "Full-Stack Engineer", time: "14:05", add: 22, del: 9 },
  ],
};

// The project branch (newest first). Merges are added by the Project Lead as changes land.
export const projectCommits: Record<string, Commit[]> = {
  lumen: [
    { sha: "8e10a3b", message: "Merge 2.1 Lesson data model and sample lessons", author: "Project Lead", time: "Nov 27", add: 412, del: 3 },
    { sha: "c4f2d91", message: "Merge 1.3 Design tokens and type scale", author: "Project Lead", time: "Nov 26", add: 188, del: 12 },
    { sha: "a90e7c5", message: "Merge 1.2 Parent sign-in", author: "Project Lead", time: "Nov 25", add: 356, del: 20 },
    { sha: "3b18e04", message: "Merge 1.1 Expo app shell and navigation", author: "Project Lead", time: "Nov 24", add: 1210, del: 0 },
  ],
  atlas: [
    { sha: "f02c6aa", message: "Merge 1.2 Billing calls through v2 with shadow comparison", author: "Project Lead", time: "Nov 27", add: 640, del: 88 },
  ],
  folio: [{ sha: "0d7e221", message: "Merge 3.2 Launch checklist", author: "Project Lead", time: "Nov 19", add: 40, del: 6 }],
};

export const shaFor = (s: string) => Array.from(s).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(7, "0").slice(0, 7);
