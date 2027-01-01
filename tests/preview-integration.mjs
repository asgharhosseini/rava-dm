// Real Windows Tauri + Chromium + Native Messaging, with isolated data and a
// dedicated test host name. Never edits the user's Rava registration/profile.
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, cp, readFile, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import path from "node:path";
if (process.platform !== "win32")
  throw Error("This installed-host harness requires Windows.");
await mkdir(".local", { recursive: true });
const qa = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
await mkdir(qa, { recursive: true });
const appVersion = JSON.parse(await readFile("package.json", "utf8")).version;
const root = await mkdtemp(path.resolve(".local/preview-integration-"));
const dataRoot = path.join(root, "data");
await mkdir(dataRoot);
// Browser setup is tested separately. Do not let its first-launch modal compete
// with download confirmation in this isolated integration profile.
await writeFile(
  path.join(dataRoot, "chrome-setup.json"),
  JSON.stringify({ decision: "never", next_prompt: 0, prepared: false }),
);
const id = JSON.parse(await readFile("extensions/identity.json", "utf8"))
  .chromium.id;
const host = "io.github.asgharhosseini.rava.previewtest";
const key = "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\" + host;
const binaries = path.resolve(process.env.RAVA_BIN_DIR || "target/release");
const env = { ...process.env, RAVA_DATA_DIR: dataRoot };
await writeFile(
  path.join(dataRoot, "native-host.json"),
  JSON.stringify({ allowed_origins: [`chrome-extension://${id}/`] }),
);
const extensionPath = path.join(root, "extension");
await cp("extensions/dist/chromium", extensionPath, { recursive: true });
const protocol = await readFile(
  path.join(extensionPath, "protocol.js"),
  "utf8",
);
await writeFile(
  path.join(extensionPath, "protocol.js"),
  protocol.replace("io.github.asgharhosseini.rava", host),
);
const manifest = path.join(root, "host.json");
await writeFile(
  manifest,
  JSON.stringify({
    name: host,
    description: "Rava isolated preview integration test",
    path: path.join(binaries, "rava-native.exe"),
    type: "stdio",
    allowed_origins: [`chrome-extension://${id}/`],
  }),
);
let preexisting = false;
try {
  execFileSync("reg", ["query", key], { stdio: "ignore", windowsHide: true });
  preexisting = true;
} catch {}
if (preexisting)
  throw Error(
    "The dedicated test host already exists; inspect it before rerunning.",
  );
let registered = false;
const clipPath = path.join(root, "silent.webm");
execFileSync(
  "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=480x270:rate=12",
    "-t",
    "2",
    "-an",
    "-c:v",
    "libvpx",
    "-b:v",
    "180k",
    clipPath,
  ],
  { windowsHide: true },
);
const clip = await readFile(clipPath);
const audioPath = path.join(root, "silence.m4a");
execFileSync(
  "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=48000:cl=stereo",
    "-t",
    "2",
    "-c:a",
    "aac",
    audioPath,
  ],
  { windowsHide: true },
);
const audioBytes = await readFile(audioPath);
const payload = Buffer.alloc(512 * 1024, 73);
const server = createServer((req, res) => {
  if (req.url.startsWith("/audio-track")) {
    res.writeHead(200, {
      "Content-Type": "audio/mp4",
      "Content-Length": audioBytes.length,
    });
    res.end(req.method === "HEAD" ? undefined : audioBytes);
    return;
  }
  if (req.url.startsWith("/silent.webm")) {
    res.writeHead(200, {
      "Content-Type": "video/webm",
      "Content-Length": clip.length,
    });
    res.end(req.method === "HEAD" ? undefined : clip);
    return;
  }
  if (req.url.startsWith("/file")) {
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2]
      ? Math.min(Number(range[2]), payload.length - 1)
      : payload.length - 1;
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "text/plain",
      "Content-Disposition": "attachment",
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ETag: '"preview-fixture"',
      ...(range
        ? { "Content-Range": `bytes ${start}-${end}/${payload.length}` }
        : {}),
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    let offset = start;
    const timer = setInterval(() => {
      if (offset > end) {
        clearInterval(timer);
        res.end();
      } else {
        res.write(payload.subarray(offset, Math.min(end + 1, offset + 8192)));
        offset += 8192;
      }
    }, 15);
    res.on("close", () => clearInterval(timer));
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(
    `<!doctype html><meta charset="utf-8"><title>Rava owned silent preview fixture</title><style>body{font:16px system-ui;margin:32px;background:#f2f4f4;color:#26322f}video{width:480px;height:270px}a{display:inline-block;margin:12px;padding:12px}</style><h1>Rava · download review test</h1><p>Locally generated video. No audio or external media.</p><video controls loop muted src="/silent.webm"></video><p>${["captured", "declined", "expired", "fallback", "excluded"].map((n) => `<a href="/file?name=${n}" download>${n} file</a>`).join("")}</p>`,
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const debuggerReservation = createServer();
await new Promise((r) => debuggerReservation.listen(0, "127.0.0.1", r));
const debugPort = debuggerReservation.address().port;
await new Promise((r) => debuggerReservation.close(r));
let browser, context, app;
const report = {
  platform: "Windows x64",
  mocked: false,
  media: "locally generated silent WebM and text bytes",
  checks: [],
};
const wait = async (fn, label, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error(label);
};
try {
  execFileSync(
    "reg",
    ["add", key, "/ve", "/t", "REG_SZ", "/d", manifest, "/f"],
    { stdio: "ignore", windowsHide: true },
  );
  registered = true;
  app = spawn(path.join(binaries, "rava.exe"), [], {
    env: {
      ...env,
      WEBVIEW2_USER_DATA_FOLDER: path.join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort} --remote-debugging-address=127.0.0.1`,
    },
    windowsHide: true,
    stdio: "ignore",
  });
  await wait(async () => {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
      return true;
    } catch {
      return false;
    }
  }, "Tauri did not start");
  const desktop = browser.contexts()[0].pages()[0];
  await desktop.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const invoke = (command, args) =>
    desktop.evaluate(
      ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
      { command, args },
    );
  const initial = await invoke("snapshot");
  assert.equal(initial.version, appVersion);
  await invoke("save_settings", {
    settings: {
      ...initial.settings,
      download_dir: path.join(root, "files"),
      categorize: false,
      language: "en",
      theme: "light",
      connections: 2,
    },
  });
  context = await chromium.launchPersistentContext(
    path.join(root, "chromium"),
    {
      channel: "chromium",
      headless: true,
      env,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
      acceptDownloads: true,
      viewport: { width: 1100, height: 900 },
    },
  );
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  assert.equal(worker.url().split("/")[2], id);
  report.extensionVersion = await worker.evaluate(
    () => chrome.runtime.getManifest().version,
  );
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup
    .getByRole("button", { name: "Check connection", exact: true })
    .click();
  await wait(
    async () =>
      (await popup.locator("#status").textContent()).includes(appVersion),
    "Native host connection failed",
  );
  report.checks.push(
    `Real ${appVersion} capability handshake through dedicated native host`,
  );
  await popup.locator("#capture").check();
  const page = await context.newPage();
  await page.goto(base);
  await page.locator("video").evaluate((v) => v.play());
  await page.evaluate(() => fetch("/audio-track").then((r) => r.arrayBuffer()));
  await wait(
    () =>
      worker.evaluate(async () => {
        const cache =
          (await chrome.storage.session.get("mediaCacheV3")).mediaCacheV3 || [];
        return cache.some(([, frames]) =>
          frames.some(([, sources]) => sources.some((s) => s.kind === "audio")),
        );
      }),
    "Audio response was not observed by the extension",
  );
  const video = page.locator("[data-rava-video]");
  await video
    .getByRole("button", { name: "↓ Download · Rava", exact: true })
    .click();
  await video.getByLabel("Audio track").selectOption(`${base}/audio-track`);
  await video
    .getByRole("button", { name: "Send to Rava", exact: true })
    .click();
  await desktop
    .getByRole("heading", { name: "Review download", exact: true })
    .waitFor();
  assert.equal((await invoke("snapshot")).downloads.length, 0);
  await desktop.getByLabel("After confirmation").selectOption("queue");
  await desktop
    .getByRole("button", { name: "Confirm download", exact: true })
    .click();
  await wait(
    async () => (await invoke("snapshot")).downloads.length === 1,
    "Video not queued after confirmation",
  );
  assert.equal((await invoke("snapshot")).downloads[0].status, "paused");
  const mediaJob = (await invoke("snapshot")).downloads[0];
  assert.equal(mediaJob.media.kind, "split");
  await invoke("control_download", { id: mediaJob.id, action: "resume" });
  await wait(
    async () => (await invoke("snapshot")).downloads[0].status === "completed",
    "Native audio/video merge did not complete",
  );
  const probe = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "json",
        path.join(mediaJob.directory, mediaJob.filename),
      ],
      { encoding: "utf8", windowsHide: true },
    ),
  );
  assert(
    probe.streams.some((s) => s.codec_type === "video") &&
      probe.streams.some((s) => s.codec_type === "audio"),
  );
  report.checks.push(
    "Actual extension/native/desktop review preserves selected video/audio and FFmpeg creates a file with both tracks after confirmation/resume",
  );
  report.checks.push(
    "Video button opens real desktop review; choosing queue keeps it paused",
  );
  // Finish the first file's explicit completion flow before requesting another
  // review, just as a user would. Download reviews never cover another dialog.
  const completed = desktop.getByRole("dialog", {
    name: "Download complete",
    exact: true,
  });
  await completed.waitFor();
  await completed
    .getByLabel("Do not show this dialog again", { exact: true })
    .check();
  await completed
    .locator(".modal-footer")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await completed.waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "captured file", exact: true }).click();
  await desktop
    .getByRole("heading", { name: "Review download", exact: true })
    .waitFor();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) =>
            d.url.includes("name=captured") &&
            d.paused &&
            d.state === "in_progress",
        ),
      ),
    "Chrome was not held during review",
  );
  assert.equal((await invoke("snapshot")).downloads.length, 1);
  await desktop.getByLabel("File name", { exact: true }).fill("confirmed.txt");
  await desktop.getByLabel("Choose or create a queue").fill("Browser queue");
  await desktop
    .getByLabel("Remember this exact folder for next downloads")
    .check();
  await desktop.screenshot({
    path: `${qa}/browser-capture-review-${appVersion}.png`,
    animations: "disabled",
  });
  await desktop
    .getByRole("button", { name: "Confirm download", exact: true })
    .click();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=captured") && d.error === "USER_CANCELED",
        ),
      ),
    "Browser not cancelled after confirmation",
  );
  await wait(
    async () =>
      (await invoke("snapshot")).downloads.some(
        (d) => d.filename === "confirmed.txt" && d.status === "completed",
      ),
    "Confirmed file did not finish",
  );
  assert.deepEqual(
    await readFile(path.join(root, "files/confirmed.txt")),
    payload,
  );
  report.checks.push(
    "Browser remains paused before approval, then cancels and transfers byte-exact selected file",
  );
  await page.getByRole("link", { name: "declined file", exact: true }).click();
  await desktop
    .getByRole("heading", { name: "Review download", exact: true })
    .waitFor();
  await desktop.getByRole("button", { name: "Cancel", exact: true }).click();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=declined") && d.state === "complete",
        ),
      ),
    "Declined capture did not resume",
  );
  assert.equal((await invoke("snapshot")).downloads.length, 2);
  report.checks.push(
    "Desktop cancellation resumes real Chrome download with no Rava job",
  );
  await page.getByRole("link", { name: "expired file", exact: true }).click();
  await desktop
    .getByRole("heading", { name: "Review download", exact: true })
    .waitFor();
  const pending = (await invoke("snapshot")).pending.find((p) =>
    p.request.url.includes("name=expired"),
  );
  assert(pending);
  // Controlled clock fixture: expires only this isolated DB request, no 120s sleep.
  const db = new DatabaseSync(path.join(dataRoot, "rava.db"));
  const expired = { ...pending, expires_at: 0 };
  db.prepare("UPDATE intake SET payload=? WHERE id=?").run(
    JSON.stringify(expired),
    pending.id,
  );
  db.close();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=expired") && d.state === "complete",
        ),
      ),
    "Expired capture did not resume",
  );
  assert.equal((await invoke("snapshot")).downloads.length, 2);
  report.checks.push(
    "Controlled fixture expiry closes review and resumes real Chrome transfer",
  );
  await worker.evaluate(() => {
    globalThis.failedNativeCalls = 0;
    chrome.runtime.sendNativeMessage = async () => {
      globalThis.failedNativeCalls++;
      throw Error("test: native unavailable");
    };
  });
  await page.getByRole("link", { name: "fallback file", exact: true }).click();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=fallback") && d.state === "complete",
        ),
      ),
    "Native error fallback failed",
  );
  report.checks.push("Injected native failure resumes real browser transfer");
  const attempts = await worker.evaluate(() => globalThis.failedNativeCalls);
  await worker.evaluate(() =>
    chrome.storage.local.set({ excludedSites: ["127.0.0.1"] }),
  );
  await page.getByRole("link", { name: "excluded file", exact: true }).click();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=excluded") && d.state === "complete",
        ),
      ),
    "Exclusion failed",
  );
  assert.equal(
    await worker.evaluate(() => globalThis.failedNativeCalls),
    attempts,
  );
  report.checks.push("Excluded host bypasses native capture");
  const result = await invoke("snapshot");
  assert.equal(result.settings.last_queue, "Browser queue");
  assert.equal(result.settings.last_download_dir, path.join(root, "files"));
  assert.equal(result.pending.length, 0);
  report.passed = true;
  await writeFile(
    `${qa}/preview-integration-result-${report.extensionVersion}.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  for (const [index, testPage] of (
    browser?.contexts()[0]?.pages() || []
  ).entries()) {
    if (!testPage.isClosed()) {
      await testPage
        .screenshot({ path: `${qa}/preview-failure-desktop-${index}.png` })
        .catch(() => {});
      console.error(
        (
          await testPage
            .locator("body")
            .innerText()
            .catch(() => "")
        ).slice(-2500),
      );
    }
  }
  throw error;
} finally {
  await context?.close();
  await browser?.close().catch(() => {});
  if (app?.exitCode === null) app.kill();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  // This exact test-only key was absent before the test; production registration
  // is never read, replaced or deleted.
  if (registered)
    execFileSync("reg", ["delete", key, "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
}
