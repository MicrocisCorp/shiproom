import type { Permission } from "@shiproom/domain";
import type { Role } from "@shiproom/protocol";

type Session = NonNullable<Role["terminalSession"]>;

const claudeAccess: Record<Permission, string> = {
  read: "--restricted --strict-mcp-config --tools Read,Glob,Grep,AskUserQuestion --permission-mode manual",
  ask: "--setting-sources user --permission-mode acceptEdits",
  auto: "--setting-sources user --permission-mode auto",
  full: "--setting-sources user --dangerously-skip-permissions",
};
const codexAccess: Record<Permission, string> = {
  read: "--sandbox read-only --ask-for-approval never",
  ask: "--sandbox workspace-write --ask-for-approval on-request",
  auto: "--approve-for-me",
  full: "--sandbox danger-full-access --ask-for-approval never",
};

export function terminalResume(session: Session, permission: Permission, windows: boolean, codexHome?: string) {
  if (!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(session.id) || /[\x00-\x1f\x7f]/.test(session.folder)) return undefined;
  const mode = session.codeMode;
  const codexMode = mode ? `--${mode === "on" ? "enable" : "disable"} code_mode ` : "";
  const command = session.provider === "claude"
    ? `claude --resume ${session.id} ${claudeAccess[permission]}`
    : `codex ${codexMode}${codexAccess[permission]} resume ${session.id}`;
  // PowerShell also treats typographic quotes as string delimiters.
  if (windows && /[‘’‚‛]/.test(session.folder)) return undefined;
  const claudeMode = session.provider === "claude" && mode ? (mode === "on" ? "1" : "0") : undefined;
  if (windows && claudeMode) {
    const key = "$env:CLAUDE_CODE_EXPERIMENTAL_CODE_MODE";
    return `& { Set-Location -LiteralPath '${session.folder.replace(/'/g, "''")}' -ErrorAction Stop; $previous = ${key}; try { ${key} = '${claudeMode}'; ${command} } finally { ${key} = $previous } }`;
  }
  if (windows) return `& { Set-Location -LiteralPath '${session.folder.replace(/'/g, "''")}' -ErrorAction Stop; ${command} }`;
  const home = session.provider === "codex" && codexHome ? `CODEX_HOME='${codexHome.replace(/'/g, "'\\''")}' ` : "";
  const path = session.folder.replace(/'/g, "'\\''");
  return `cd -- '${path}' && ${home}${claudeMode ? `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=${claudeMode} ` : ""}${command}`;
}
