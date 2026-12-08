import { expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import billing from "../apps/desktop/electron/billing.cjs";

it("starts only on use, preserves the week across relaunch, and requires opt-in after expiry", async () => {
  const dir = mkdtempSync(join(tmpdir(), "shiproom-access-"));
  const expires = Math.floor(Date.now() / 1000) + 604800;
  const shell = { openExternal: vi.fn() };
  const launch = () => billing.subscription({ file: join(dir, "license"), shell, live: false,
    safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret", encryptString: text => Buffer.from(text), decryptString: bytes => bytes.toString() } });
  let paid = false, started = false;
  const request = vi.fn(async url => {
    const route = new URL(url).pathname;
    if(route.endsWith("/start")) started=true;
    const result = route.endsWith("/code") ? {status:"sent"} : route.endsWith("/verify") ? {token:"sr_"+"b".repeat(64)} :
      route.endsWith("/buy") ? {status:"open",url:"https://checkout.stripe.com/example"} :
      paid ? {active:true,status:"active"} : !started ? {active:false,status:"verified"} :
      {active:Date.now()<expires*1000,status:Date.now()<expires*1000?"free":"expired",trialEndsAt:expires};
    return Response.json({ ...result, sandbox: true });
  });
  vi.stubGlobal("fetch", request);
  vi.useFakeTimers();
  try {
    const first = launch();
    expect((await first.action("status")).status).toBe("signed-out");
    expect(request).not.toHaveBeenCalled();
    expect(await first.teamAllowed()).toBe(false);
    await first.action("code","reader@example.com");
    expect((await first.action("verify","123456")).status).toBe("verified");
    expect(await first.teamAllowed()).toBe(true);
    const reopened = launch();
    expect(await reopened.teamAllowed()).toBe(true);
    vi.setSystemTime(expires * 1000);
    vi.advanceTimersByTime(300001);
    expect(await reopened.teamAllowed()).toBe(false);
    expect((await reopened.action("status")).status).toBe("expired");
    expect(shell.openExternal).not.toHaveBeenCalled();
    await reopened.action("buy");
    expect(shell.openExternal).toHaveBeenCalledOnce();
    expect(await reopened.teamAllowed()).toBe(false);
    paid = true;
    expect(await reopened.teamAllowed()).toBe(true);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); }
});
