// Install in the page's own JavaScript world before React or the application bundle loads.
(() => {
  const report = error => window.shiproom?.reportError?.(error?.name, String(error?.stack ?? "").slice(0, 16000));
  function startupIssue(message) {
    const panel = document.getElementById("startup");
    if (!panel) return;
    panel.querySelector("#startup-message").textContent = message;
    const retry = panel.querySelector("button");
    retry.hidden = false;
    retry.onclick = () => location.reload();
  }
  window.addEventListener("shiproom-startup-failed", () => startupIssue("Shiproom couldn’t open the workspace."));
  setTimeout(() => {
    const panel = document.getElementById("startup");
    if (panel?.querySelector("button").hidden) {
      startupIssue("The workspace is taking longer than expected to open.");
      report(new Error("Workspace startup timed out"));
    }
  }, 10000);
  window.addEventListener("error", event => {
    report(event.error);
    if (event.target instanceof HTMLScriptElement || event.error) startupIssue("Shiproom couldn’t finish loading.");
  }, true);
  window.addEventListener("unhandledrejection", event => { report(event.reason); startupIssue("Shiproom couldn’t finish loading."); });
})();
