// Real, opt-in Windows update test. Defaults reproduce the original 0.2.0
// baseline test; FROM/TO environment variables also cover installed upgrades.
import { chromium } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
import path from "node:path";
import { createServer } from "node:net";
if (
  process.platform !== "win32" ||
  process.env.RAVA_TEST_INSTALLED_UPDATE !== "1"
)
  throw new Error("Explicit RAVA_TEST_INSTALLED_UPDATE=1 is required.");
const fromVersion = process.env.RAVA_UPDATE_FROM || "0.2.0-rc.1";
const toVersion = process.env.RAVA_UPDATE_TO || "0.2.0";
if (
  ![fromVersion, toVersion].every((v) =>
    /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?$/.test(v),
  )
)
  throw Error("Valid FROM/TO versions are required");
const suffix = toVersion === "0.2.0" ? "" : `-${toVersion}`;
const directory = path.join(process.env.LOCALAPPDATA, "Rava");
const cli = path.join(directory, "rava-cli.exe");
const jobs = () =>
  JSON.parse(
    execFileSync(cli, ["list"], { encoding: "utf8", windowsHide: true }),
  );
const before = jobs();
assert(
  !before.some((j) => ["downloading", "pausing"].includes(j.status)),
  "Pause active user downloads before testing",
);
const settings = execFileSync(cli, ["settings"], {
  encoding: "utf8",
  windowsHide: true,
});
const extensionPath = path.join(directory, "Extensions/Chrome/manifest.json");
const extension = await readFile(extensionPath, "utf8");
const archive = unzipSync(
  await readFile(
    `.local/public-${toVersion}/Rava-${toVersion}-windows-x64-portable.zip`,
  ),
);
const reference = Buffer.from(archive["Rava.exe"]);
// Tauri patches this fixed-width marker for each installer and restores UNK for
// portable output. Only the comparison reference in memory is adjusted; neither
// the installer nor the installed file/signature is ever modified.
const unknownMarker = Buffer.from("__TAURI_BUNDLE_TYPE_VAR_UNK");
const nsisMarker = Buffer.from("__TAURI_BUNDLE_TYPE_VAR_NSS");
const markerOffset = reference.indexOf(unknownMarker);
assert(
  markerOffset >= 0 &&
    reference.indexOf(unknownMarker, markerOffset + 1) === -1,
  "Expected exactly one portable Tauri bundle marker",
);
nsisMarker.copy(reference, markerOffset);
const expected = createHash("sha256").update(reference).digest("hex");
await mkdir(".local/updater-installed-webview", { recursive: true });
const reservation = createServer();
await new Promise((r) => reservation.listen(0, "127.0.0.1", r));
const debugPort = reservation.address().port;
await new Promise((r) => reservation.close(r));
const app = spawn(path.join(directory, "rava.exe"), [], {
  windowsHide: true,
  env: {
    ...process.env,
    WEBVIEW2_USER_DATA_FOLDER: path.resolve(".local/updater-installed-webview"),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort} --remote-debugging-address=127.0.0.1`,
  },
  stdio: "ignore",
});
let browser;
const wait = async (fn, label, timeout = 30000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      if (await fn()) return;
    } catch {
      /* Installer may temporarily replace a file or WebView endpoint. */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(label);
};
const report = {
  platform: "Windows x64",
  mocked: false,
  from: fromVersion,
  to: toVersion,
  checks: [],
};
try {
  await wait(async () => {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
      return true;
    } catch {
      return false;
    }
  }, "Rava debug connection unavailable");
  const page = browser.contexts()[0].pages()[0];
  await page.waitForSelector(".sidebar-bottom");
  const meta = await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("check_update"),
  );
  assert.equal(meta.currentVersion, report.from);
  assert.equal(meta.version, report.to);
  report.checks.push("Real dedicated GitHub feed detects newer SemVer release");
  await page.locator(".sidebar-bottom nav .nav-item").nth(2).click();
  await page.locator(".update-action").click();
  await page.getByRole("dialog").waitFor();
  await wait(
    async () =>
      (await page.getByRole("dialog").textContent()).includes(
        `${fromVersion} → ${toVersion}`,
      ),
    "Real update metadata did not finish loading",
  );
  await page.screenshot({
    path: `docs/qa/installed-update-dialog${suffix}.png`,
    animations: "disabled",
  });
  const start = () =>
    page
      .getByRole("button", {
        name: /^(Update and restart|آپدیت و راه‌اندازی مجدد)$/,
      })
      .click();
  await start();
  await page
    .getByRole("button", { name: /^(Cancel download|لغو دریافت)$/ })
    .click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Update cancelled" })
    .waitFor();
  assert.equal(app.exitCode, null);
  report.checks.push(
    "Actual updater download cancels without closing the app or changing jobs",
  );
  await page.getByRole("button", { name: /^(Try again|تلاش دوباره)$/ }).click();
  await wait(
    () =>
      page
        .getByRole("button", {
          name: /^(Update and restart|آپدیت و راه‌اندازی مجدد)$/,
        })
        .count()
        .then(Boolean),
    "Update retry did not recover",
  );
  await start();
  await wait(
    async () => app.exitCode !== null,
    "Updater did not launch installer",
    180000,
  );
  await wait(
    async () =>
      createHash("sha256")
        .update(await readFile(path.join(directory, "rava.exe")))
        .digest("hex") === expected,
    "Installed binary differs from the published build with its standard NSIS marker",
    120000,
  );
  report.checks.push(
    "Official signed updater downloads GitHub artifact and installs the published binary with Tauri's standard UNK-to-NSS bundle marker",
  );
  await wait(
    async () => {
      try {
        const newer = await chromium.connectOverCDP(
          `http://127.0.0.1:${debugPort}`,
        );
        const current = newer.contexts()[0]?.pages()[0];
        const latest = await current.evaluate(() =>
          window.__TAURI_INTERNALS__.invoke("check_update"),
        );
        await newer.close();
        return latest === null;
      } catch {
        return false;
      }
    },
    "Installed app did not restart or report the current release",
    60000,
  );
  report.checks.push("Restarted app reports no newer release");
  const after = jobs();
  assert.deepEqual(
    after.map(({ id, status }) => ({ id, status })),
    before.map(({ id, status }) => ({ id, status })),
  );
  const updatedSettings = JSON.parse(
    execFileSync(cli, ["settings"], { encoding: "utf8", windowsHide: true }),
  );
  for (const [key, value] of Object.entries(JSON.parse(settings)))
    assert.deepEqual(updatedSettings[key], value, `Preserve setting: ${key}`);
  assert.equal(await readFile(extensionPath, "utf8"), extension);
  report.checks.push(
    "Existing job IDs/statuses, settings and extension manifest preserved",
  );
  report.installedSha256 = expected;
  report.passed = true;
  await writeFile(
    `docs/qa/installed-updater-result${suffix}.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close().catch(() => {});
  // The original launcher exits during a successful update. The caller restores
  // a normal launch after the test; no user downloads or settings are deleted.
}
