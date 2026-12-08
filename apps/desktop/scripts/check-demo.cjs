const { _electron } = require("playwright-core");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

async function checkDemo() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "shiproom-demo-"));
  let desktop;
  try {
    const env = { ...process.env, SHIPROOM_DEMO: "1", SHIPROOM_POSTHOG_PROJECT_TOKEN: "" };
    delete env.SHIPROOM_DEV_URL;
    delete env.ELECTRON_RUN_AS_NODE;
    desktop = await _electron.launch({
      executablePath: require("electron"), env,
      args: ["--user-data-dir=" + profile, path.resolve(__dirname, "..")],
    });
    const page = await desktop.firstWindow({ timeout: 30000 });
    page.setDefaultTimeout(15000);
    await page.getByRole("button", { name: /Lumen Reading/ }).click();
    await page.getByRole("tab", { name: /Decisions/ }).click();
    await page.getByRole("radio", { name: /SQLite on device/ }).click();
    await page.getByRole("button", { name: "Go with “SQLite on device”" }).click();
    await page.getByText("Offline lesson storage: SQLite on device", { exact: true }).waitFor();

    await page.getByRole("button", { name: /Atlas API migration/ }).click();
    await page.getByRole("tab", { name: /Decisions/ }).click();
    await page.getByRole("radio", { name: /Move the deadline to Dec 6/ }).click();
    await page.getByRole("button", { name: "Go with “Move the deadline to Dec 6”" }).click();
    await page.getByText("Deadline for the v2 migration: Move the deadline to Dec 6", { exact: true }).waitFor();
    console.log("Passed: the desktop recorded the Atlas deadline choice in project history.");

    await page.getByRole("button", { name: /Harbor Invoices/ }).click();
    await page.getByRole("tab", { name: /^Plan/ }).click();
    await page.getByRole("button", { name: "Approve milestone", exact: true }).click();
    await page.getByRole("tab", { name: /Decisions/ }).click();
    await page.getByText(/milestone approved/i).first().waitFor();

    await page.getByRole("button", { name: /Portfolio site/ }).click();
    await page.getByRole("tab", { name: /Decisions/ }).click();
    await page.getByText("Shipped to production", { exact: true }).waitFor();
    console.log("Passed all four desktop demo projects.");
  } finally {
    if (desktop) await desktop.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

checkDemo().catch(error => { console.error(error); process.exitCode = 1; });
