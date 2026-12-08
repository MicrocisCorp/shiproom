import { describe, expect, it } from "vitest";
import { terminalResume } from "./terminalResume";

const session = { provider: "claude", id: "session-123", folder: "/project/it's a worktree", permission: "read" } as const;

describe("native terminal resume", () => {
  it("passes the worktree and session literally to a POSIX shell", () => {
    const command = terminalResume(session, "read", false)!;
    expect(command).toContain("cd -- '/project/it'\\''s a worktree' && claude --resume session-123 --restricted");
  });

  it("carries the provider's experimental mode into the terminal", () => {
    expect(terminalResume({ ...session, codeMode: "on" }, "ask", false)).toContain("CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude");
    expect(terminalResume({ ...session, provider: "codex", codeMode: "off" }, "ask", false)).toContain("codex --disable code_mode ");
  });
  it("uses Codex's own resume and approval options", () => {
    expect(terminalResume({ ...session, provider: "codex" }, "ask", false)).toContain("codex --sandbox workspace-write --ask-for-approval on-request resume session-123");
  });
  it("quotes PowerShell paths and rejects malformed session IDs", () => {
    expect(terminalResume(session, "auto", true)).toContain("Set-Location -LiteralPath '/project/it''s a worktree'");
    expect(terminalResume({ ...session, id: "--last" }, "read", false)).toBeUndefined();
  });
});
