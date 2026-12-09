import { expect, it } from "vitest";
import type { SessionWorktrees } from "@shiproom/host-port";
import { answer, create, setup } from "./engine.fixture";

it("routes identical approval IDs and late replies to the owning chat and restores both logs", async () => {
  const held: (() => boolean)[] = [];
  const worktrees: SessionWorktrees = {
    async create(_, id) { return { folder: "/trees/" + id, baseBranch: "main", branch: "sessions/" + id, baseCommit: "a".repeat(40) }; },
    async review() { throw Error("unused"); },
    async integrate() { throw Error("unused"); },
  };
  const { engine, provider, logs, settled } = await setup({
    hold: play => { held.push(play); },
    turn: text => [{ type: "permission-asked", request: "one", tool: "Run", what: text }, ...answer("Finished " + text)],
  }, { worktrees });
  engine.send(create);
  engine.send({ type: "create-session", project: "p1", id: "second" });
  await settled();
  engine.send({ type: "say", project: "p1", text: "First task" });
  engine.send({ type: "say", project: "second", text: "Second task" });
  for (const play of held) { play(); play(); }
  expect(provider.sessions.map(s => s.spec.folder)).toEqual(["/Users/me/Code/field-notes", "/trees/second"]);
  expect(provider.sessions.every(s => !s.spec.resume)).toBe(true);
  engine.send({ type: "look", project: "p1", view: "briefing" });
  engine.send({ type: "answer-permission", project: "second", request: "one", allow: true });
  expect(provider.sessions.map(s => s.answers.length)).toEqual([0, 1]);
  while (held[1]()) { /* finish the background turn */ }
  engine.send({ type: "agent-pause", project: "p1", roleId: "orchestrator" });
  engine.send({ type: "archive-session", project: "second", archived: true });
  await engine.stop();
  const restored = await setup({}, { worktrees, logs });
  const sessions = restored.engine.snapshot().missions;
  expect(sessions.find(m => m.meta.id === "second")).toMatchObject({ archived: true, sessionTitle: "Second task", checkout: { parent: "p1" } });
  expect(JSON.stringify(restored.project().events)).not.toContain("Second task");
  expect(restored.engine.projectFolder("second")).toBe("/trees/second");
  expect(restored.project().hasRunningAgents).toBe(false);
  await restored.engine.stop();
});

it("opens a folder chat without Git and carries its conversation into a coding checkout", async () => {
  const worktrees: SessionWorktrees = {
    async create(_, id, interactive) {
      if (!interactive) return null;
      return { folder: "/trees/" + id, branch: "sessions/" + id, baseBranch: "main", baseCommit: "b".repeat(40), repository: "child" };
    },
    async review() { throw Error("unused"); },
    async integrate() { throw Error("unused"); },
  };
  const { engine, settled, provider, logs } = await setup({}, { worktrees });
  engine.send(create);
  engine.send({ type: "create-session", project: "p1", id: "chat" });
  await settled();
  engine.send({ type: "set-permission", project: "chat", level: "full" });
  engine.send({ type: "say", project: "chat", text: "Discuss the layout" });
  await settled();
  expect(provider.sessions[0].spec).toMatchObject({ folder: create.folder, permission: "read" });
  engine.send({ type: "enable-session-coding", project: "chat" });
  await settled();
  engine.send({ type: "say", project: "chat", text: "Implement it" });
  await settled();
  expect(provider.sessions[1].spec.folder).toBe("/trees/chat");
  expect(provider.sessions[1].heard.join(" ")).toContain("Discuss the layout");
  await engine.stop();
  const restored = await setup({}, { worktrees, logs });
  expect(restored.engine.projectFolder("chat")).toBe("/trees/chat");
  expect(restored.engine.snapshot().missions.find(m => m.meta.id === "chat")).toMatchObject({ sessionParent: "p1", sessionTitle: "Discuss the layout", checkout: { repository: "child" } });
  await restored.engine.stop();
});
