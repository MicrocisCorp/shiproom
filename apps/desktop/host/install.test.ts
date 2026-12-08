import { expect, it, vi } from "vitest";
import type { Processes } from "@shiproom/host-port";
import { installCli, validSource, vendorInstallers } from "./install";

function fixture() {
  const run = vi.fn<Processes["run"]>().mockResolvedValue({ code: 0, out: "", err: "" });
  const locate = vi.fn<Processes["locate"]>();
  return { run, locate, spawn: vi.fn() };
}

it.each([...vendorInstallers])("downloads and runs the published %s installer, then checks for the CLI", async (id, source) => {
  const machine = fixture();
  machine.locate.mockResolvedValueOnce(null).mockResolvedValueOnce("/installed");
  await installCli(machine, source, id, "/unused");
  const [, args] = machine.run.mock.calls[0]!;
  expect(args.at(-1)).toBe(source);
  expect(machine.run.mock.calls[1]![1]).toEqual(process.platform === "win32" ? ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", args.at(-2)] : [args.at(-2)]);
  expect(machine.locate.mock.calls).toEqual([[id], [id]]);
});

it("skips an already installed CLI and never executes a failed download", async () => {
  const machine = fixture();
  machine.locate.mockResolvedValueOnce("/installed").mockResolvedValue(null);
  const install = () => installCli(machine, vendorInstallers.get("claude")!, "claude", "/unused");
  await install();
  expect(machine.run).not.toHaveBeenCalled();
  machine.run.mockResolvedValueOnce({ code: 1, out: "", err: "offline" });
  await expect(install()).rejects.toThrow("download failed");
  expect(machine.run).toHaveBeenCalledTimes(1);
});

it.skipIf(process.platform === "win32")("requires a custom npm install to actually supply the requested executable", async () => {
  const machine = fixture();
  machine.locate.mockImplementation(async name => ["node", "npm"].includes(name) ? "/bin/" + name : null);
  await expect(installCli(machine, "@vendor/cli", "custom", "/unused")).rejects.toThrow("could not find custom");
  expect(machine.run.mock.calls[0]![1].slice(-2)).toEqual(["--", "@vendor/cli"]);
});

it("accepts installer sources and rejects command strings, flags and credential URLs", () => {
  for (const source of ["@example/tool", "example-cli", "https://example.org/install.sh"]) expect(validSource(source)).toBe(true);
  for (const source of ["-g", "tool && whoami", "file:///tmp/install", "https:example.org", "https://user:secret@example.org/install"]) expect(validSource(source)).toBe(false);
});
