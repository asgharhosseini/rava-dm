// Real Windows Tauri/WebView2 smoke test; no mocked invoke or progress data.
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

if (process.platform !== "win32")
  throw new Error("This smoke harness targets WebView2 on Windows.");
const binaryDirectory = path.resolve(
  process.env.RAVA_BIN_DIR || "target/release",
);
await mkdir(".local", { recursive: true });
const qa = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
await mkdir(qa, { recursive: true });
const root = await mkdtemp(path.resolve(".local/native-desktop-"));
// This test concerns downloads. Keep the unrelated, opt-in setup prompt out of
// its isolated profile before the first renderer observes the saved choice.
await writeFile(
  path.join(root, "chrome-setup.json"),
  JSON.stringify({ decision: "never", next_prompt: 0, prepared: false }),
);
const output = path.join(root, "downloads");
const data = Buffer.alloc(8 * 1024 * 1024 + 17);
for (let i = 0; i < data.length; i++) data[i] = i % 251;
const expected = createHash("sha256").update(data).digest("hex");
let getRequests = 0;
const server = createServer((request, response) => {
  if (request.method === "GET") getRequests++;
  const range = request.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
  const start = range ? Number(range[1]) : 0;
  const end = range ? Number(range[2]) : data.length - 1;
  if (range)
    response.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${data.length}`,
      "Content-Length": end - start + 1,
      ETag: '"native-fixture-v1"',
    });
  else
    response.writeHead(200, {
      "Content-Length": data.length,
      ETag: '"native-fixture-v1"',
    });
  let offset = start;
  const timer = setInterval(() => {
    if (offset > end) {
      clearInterval(timer);
      response.end();
      return;
    }
    const next = Math.min(end + 1, offset + 16384);
    response.write(data.subarray(offset, next));
    offset = next;
  }, 15);
  response.on("close", () => clearInterval(timer));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const debuggerReservation = createServer();
await new Promise((r) => debuggerReservation.listen(0, "127.0.0.1", r));
const debugPort = debuggerReservation.address().port;
await new Promise((r) => debuggerReservation.close(r));
const env = {
  ...process.env,
  RAVA_DATA_DIR: root,
  WEBVIEW2_USER_DATA_FOLDER: path.join(root, "webview"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort} --remote-debugging-address=127.0.0.1`,
};
const app = spawn(path.join(binaryDirectory, "rava.exe"), [], {
  env,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let stderr = "";
app.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Wait for WebView2. */
    }
    if (app.exitCode !== null)
      throw new Error(`Rava exited: ${app.exitCode}. ${stderr}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, `WebView2 debug endpoint did not become ready. ${stderr}`);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  const context = browser.contexts()[0];
  let page;
  for (let attempt = 0; attempt < 100; attempt++) {
    page = context.pages().find((p) => p.url().includes("tauri.localhost"));
    if (page) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(page, "No Tauri application page was found");
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const invoke = (command, args) =>
    page.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  const initial = await invoke("snapshot");
  assert.equal(
    initial.version,
    JSON.parse(await readFile("package.json", "utf8")).version,
  );
  await invoke("save_settings", {
    settings: {
      ...initial.settings,
      download_dir: output,
      categorize: false,
      language: "en",
      theme: "light",
      connections: 3,
    },
  });
  await page.getByRole("button", { name: "New download", exact: true }).click();
  await page
    .getByLabel("Download links", { exact: true })
    .fill(
      `Download this <${url}/native-transfer-fixture.bin> and again "${url}/native-transfer-fixture.bin"`,
    );
  await page.getByLabel("Link separator", { exact: true }).selectOption("text");
  await page.getByText("1 valid links", { exact: true }).waitFor();
  await page.getByText("1 duplicates removed", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Review download", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Review download", exact: true })
    .waitFor();
  await page.locator(".preview-size").filter({ hasText: "MB" }).waitFor();
  assert.equal((await invoke("snapshot")).downloads.length, 0);
  assert.equal(
    getRequests,
    0,
    "No file body can be requested before confirmation",
  );
  await page.screenshot({
    path: `${qa}/native-download-review.png`,
    animations: "disabled",
  });
  await page
    .getByRole("button", { name: "Confirm download", exact: true })
    .click();
  let snapshot;
  // Real IPC mutations and disk checkpoints, with no mocked desktop bridge.
  for (let attempt = 0; attempt < 100; attempt++) {
    snapshot = await invoke("snapshot");
    if (snapshot.downloads[0]?.downloaded > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const active = snapshot.downloads[0];
  assert.equal(active.status, "downloading");
  assert.ok(active.downloaded > 0);
  await invoke("edit_queue", { edit: { kind: "create", name: "Work" } });
  await invoke("edit_queue", { edit: { kind: "create", name: "Held" } });
  await invoke("control_queue", { queue: "Held", paused: true });
  await invoke("set_download_limits", {
    id: active.id,
    connections: 2,
    speed: 0,
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    snapshot = await invoke("snapshot");
    if (snapshot.downloads[0].status === "downloading") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(snapshot.downloads[0].status, "downloading");
  await invoke("move_downloads", { ids: [active.id], target: "Held" });
  snapshot = await invoke("snapshot");
  assert.equal(snapshot.downloads[0].status, "paused");
  assert.equal(snapshot.downloads[0].queue, "Held");
  assert.equal(snapshot.downloads[0].connection_limit, 2);
  assert.ok(snapshot.downloads[0].downloaded >= active.downloaded);
  await page.locator(".file-cell").click();
  await page.getByRole("dialog").getByRole("progressbar").waitFor();
  await page.screenshot({ path: `${qa}/native-transfer-dialog.png` });
  await page.keyboard.press("Escape");
  await invoke("edit_queue", {
    edit: { kind: "rename", name: "Held", new_name: "Paused queue" },
  });
  assert.ok(
    (await invoke("snapshot")).settings.paused_queues.includes("Paused queue"),
  );
  await invoke("edit_queue", {
    edit: { kind: "delete", name: "Work", target: "Main queue" },
  });
  await invoke("move_downloads", { ids: [active.id], target: "Main queue" });
  assert.equal((await invoke("snapshot")).downloads[0].status, "paused");
  await invoke("control_download", { id: active.id, action: "resume" });
  async function waitComplete(count) {
    for (let attempt = 0; attempt < 150; attempt++) {
      snapshot = await invoke("snapshot");
      if (
        snapshot.downloads.filter((d) => d.status === "completed").length ===
        count
      )
        return;
      const failed = snapshot.downloads.find((d) => d.status === "failed");
      if (failed) throw new Error(failed.error);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("Native transfer timed out");
  }
  await waitComplete(1);
  await page
    .getByRole("dialog", { name: "Download complete", exact: true })
    .waitFor();
  await page.screenshot({ path: `${qa}/native-completion-dialog.png` });
  await page
    .getByRole("dialog")
    .locator(".modal-footer")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  assert.deepEqual((await invoke("snapshot")).completions, []);
  const origin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/";
  await writeFile(
    path.join(root, "native-host.json"),
    JSON.stringify({ allowed_origins: [origin] }),
  );
  const host = spawn(path.join(binaryDirectory, "rava-native.exe"), [origin], {
    env,
    windowsHide: true,
  });
  const messages = [];
  host.stdout.on("data", (bytes) => messages.push(bytes));
  const message = Buffer.from(
    JSON.stringify({
      type: "prepare",
      url: `${url}/browser-intake-fixture.bin`,
    }),
  );
  const header = Buffer.alloc(4);
  header.writeUInt32LE(message.length);
  host.stdin.end(Buffer.concat([header, message]));
  const code = await new Promise((resolve, reject) => {
    host.on("error", reject);
    host.on("close", resolve);
  });
  assert.equal(code, 0);
  const response = JSON.parse(Buffer.concat(messages).subarray(4).toString());
  assert.equal(response.ok, true);
  assert.equal(response.state, "awaiting");
  await page
    .getByRole("heading", { name: "Review download", exact: true })
    .waitFor();
  assert.equal((await invoke("snapshot")).downloads.length, 1);
  await page
    .getByRole("button", { name: "Confirm download", exact: true })
    .click();
  await waitComplete(2);
  await page
    .getByRole("dialog", { name: "Download complete", exact: true })
    .waitFor();
  await page
    .getByRole("dialog")
    .getByLabel("Do not show this dialog again")
    .check();
  await page
    .getByRole("dialog")
    .locator(".modal-footer")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  assert.equal(
    (await invoke("snapshot")).settings.show_completion_dialogs,
    false,
  );
  for (const job of snapshot.downloads) {
    assert.equal(job.sha256, expected);
    assert.deepEqual(await readFile(path.join(output, job.filename)), data);
  }
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${qa}/native-windows.png`, fullPage: true });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fa");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.waitForFunction(
    () =>
      document.documentElement.dir === "rtl" &&
      document.documentElement.dataset.theme === "dark",
  );
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await page.screenshot({
    path: `${qa}/native-windows-persian.png`,
    fullPage: true,
  });
  await writeFile(
    `${qa}/native-windows-result.json`,
    JSON.stringify(
      {
        platform: "Windows x64",
        binary: path.relative(
          process.cwd(),
          path.join(binaryDirectory, "rava.exe"),
        ),
        mocked: false,
        tests: [
          "real Tauri IPC snapshot",
          "text extraction deduplicates into the existing per-file confirmation flow",
          "UI intake downloads byte-exact HTTP range fixture",
          "external native host ACK and live desktop intake",
          "SHA-256 matches both completed fixtures",
          "real IPC queue CRUD, active checkpoint/move to held queue and per-job limits",
          "completion notice acknowledgement and persisted do-not-show preference",
          "Persian RTL and dark theme persist through native settings",
        ],
        passed: true,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: native Windows app, byte-exact transfers, live native-host intake, persisted Persian/dark settings.",
  );
} finally {
  if (browser) await browser.close().catch(() => {});
  if (app.exitCode === null) app.kill();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
