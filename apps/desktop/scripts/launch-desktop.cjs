// macOS uses the outer bundle for Dock and application-switcher labels.
const { execFileSync, spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const electron = require("electron");
const desktop = path.resolve(__dirname, "..");

function macLauncher() {
  const icon = path.join(desktop, "public", "shiproom.png");
  const version = require("../package.json").version;
  const key = createHash("sha256").update(fs.readFileSync(__filename)).update(fs.readFileSync(icon))
    .update(version).update(require("electron/package.json").version).update(process.arch).digest("hex").slice(0, 16);
  const cache = path.join(desktop, "node_modules", ".cache", "shiproom-launcher");
  const target = path.join(cache, key);
  const app = "Shiproom.app";
  const executable = path.join(app, "Contents", "MacOS", "Shiproom");
  if (fs.existsSync(path.join(target, executable))) return path.join(target, executable);

  fs.mkdirSync(cache, { recursive: true });
  const stage = fs.mkdtempSync(path.join(cache, "build-"));
  try {
    const bundle = path.join(stage, app);
    execFileSync("ditto", [path.resolve(path.dirname(electron), "../.."), bundle]);
    const contents = path.join(bundle, "Contents");
    const plist = path.join(contents, "Info.plist");
    const fields = {
      CFBundleDisplayName: "Shiproom", CFBundleName: "Shiproom", CFBundleExecutable: "Shiproom",
      CFBundleIdentifier: "com.microcis.shiproom.dev", CFBundleShortVersionString: version,
      CFBundleIconFile: "Shiproom.icns",
    };
    for (const [field, value] of Object.entries(fields)) execFileSync("plutil", ["-replace", field, "-string", value, plist]);
    fs.renameSync(path.join(contents, "MacOS", path.basename(electron)), path.join(stage, executable));
    const iconset = path.join(stage, "Shiproom.iconset");
    fs.mkdirSync(iconset);
    for (const size of [16, 32, 128, 256, 512]) {
      for (const scale of [1, 2]) {
        const pixels = String(size * scale);
        const file = path.join(iconset, `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`);
        execFileSync("sips", ["-z", pixels, pixels, icon, "--out", file]);
      }
    }
    execFileSync("iconutil", ["-c", "icns", iconset, "-o", path.join(contents, "Resources", fields.CFBundleIconFile)]);
    fs.rmSync(iconset, { recursive: true });
    execFileSync("codesign", ["--force", "--sign", "-", bundle]);
    try { fs.renameSync(stage, target); }
    catch (error) { if (!fs.existsSync(path.join(target, executable))) throw error; }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
  return path.join(target, executable);
}

const child = spawn(process.platform === "darwin" ? macLauncher() : electron, [desktop, ...process.argv.slice(2)], { stdio: "inherit" });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("close", (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
