// Scripted mock of what the Project Lead finds on each check. In the real app these come from agent events.
// Only real updates: something changed, finished, failed or needs the owner. A check that finds nothing posts nothing.
export const liveScript: Record<string, { from: string; text: string }[]> = {
  lumen: [
    // Review results are not scripted here: each round posts its own lines (src/reviews.ts), once per step.
    { from: "Full-Stack Engineer", text: "Simulator recording for **2.4** is attached to its change: the highlight stays on the spoken word at 0.75× and 1.25× speed." },
  ],
  atlas: [
    { from: "Full-Stack Engineer", text: "Batched backfill deployed to staging: ++11,400 rows/s++ (was !!1,900!!)." },
    { from: "Architect", text: "New projection with batching: **Dec 4**, ++0.5 days of buffer++ if you choose to cut over on time." },
    { from: "QA Specialist", text: "Endpoint **19 of 22** shadow-tested: ++0 differences++." },
  ],
};

