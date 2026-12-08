import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { nodeProcesses } from "@shiproom/host-node";
import { installCli, vendorInstallers } from "./install";

// Opt in only on a disposable Windows runner. These are the vendors' real installers.
const live = process.platform === "win32" && process.env.SHIPROOM_TEST_PROVIDER_INSTALL === "1";
it.runIf(live).each([...vendorInstallers])("installs and launches the native %s CLI", async (id, source) => {
  const machine = nodeProcesses();
  const command = id === "gemini" ? "agy" : id;
  await installCli(machine, source, command, tmpdir());
  const path = await machine.locate(command);
  expect(path).toBeTruthy();
  const version = await machine.run(path!, ["--version"]);
  expect(version.code, version.err).toBe(0);
  expect(version.out + version.err).toMatch(/\d+\.\d+/);
}, 660_000);
