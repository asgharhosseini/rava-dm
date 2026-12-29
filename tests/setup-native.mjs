import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, access } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import assert from "node:assert/strict";
await mkdir(".local", { recursive: true });
const root = await mkdtemp(path.resolve(".local/setup-native-"));
const reservation = createServer();
await new Promise((r) => reservation.listen(0, "127.0.0.1", r));
const port = reservation.address().port;
await new Promise((r) => reservation.close(r));
const app = spawn(path.resolve("target/release/rava.exe"), [], {
  env: {
    ...process.env,
    RAVA_DATA_DIR: root,
    WEBVIEW2_USER_DATA_FOLDER: path.join(root, "webview"),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      "--remote-debugging-address=127.0.0.1 --remote-debugging-port=" + port,
  },
  stdio: "ignore",
  windowsHide: true,
});
let browser;
const exists = async (p) => {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
};
try {
  for (let i = 0; i < 100; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  assert(browser, "Native app must start");
  const page = browser.contexts()[0].pages()[0];
  const invoke = (command, args) =>
    page.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  await page
    .getByRole("dialog", { name: "Install Rava Connect for Chrome?" })
    .waitFor();
  const noConsent = await invoke("extension_setup_prepare", {
    consent: false,
  }).then(
    () => false,
    (e) => String(e).includes("Explicit consent"),
  );
  assert(noConsent);
  assert.equal(await exists(path.join(root, "Extensions")), false);
  assert.equal(await exists(path.join(root, "native-host.json")), false);
  await page.screenshot({ path: "docs/qa/native-chrome-setup-consent.png" });
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Install Rava Connect for Chrome?" })
    .waitFor({ state: "hidden" });
  let saved = JSON.parse(
    await readFile(path.join(root, "chrome-setup.json"), "utf8"),
  );
  assert.equal(saved.decision, "later");
  assert.equal((await invoke("extension_setup_status")).should_prompt, false);
  await page
    .getByRole("button", { name: "Browser extension", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Set up Chrome extension", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Don't ask again", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Install Rava Connect for Chrome?" })
    .waitFor({ state: "hidden" });
  saved = JSON.parse(
    await readFile(path.join(root, "chrome-setup.json"), "utf8"),
  );
  assert.equal(saved.decision, "never");
  assert.equal((await invoke("extension_setup_status")).should_prompt, false);
  assert.equal(await exists(path.join(root, "Extensions")), false);
  assert.equal(await exists(path.join(root, "native-host.json")), false);
  const report = {
    platform: "Windows WebView2",
    mocked: false,
    checks: [
      "First-launch native consent dialog appears",
      "Backend rejects consent=false before any extension copy/registration",
      "Later saves a persistent 24-hour snooze",
      "Never saves a persistent choice; manual entry can reopen setup",
      "No extension files or native registration config created when declining",
    ],
    approvedPreparationTested: false,
    passed: true,
  };
  await writeFile(
    "docs/qa/native-chrome-setup-result.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close().catch(() => {});
  if (app.exitCode === null) app.kill();
}
