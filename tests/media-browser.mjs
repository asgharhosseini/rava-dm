// Real isolated Chromium/content script/network observations. Native responses
// are explicitly mocked here; real FFmpeg transfers are covered by core tests.
import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import path from "node:path";
await mkdir(".local", { recursive: true });
const root = await mkdtemp(path.resolve(".local/media-browser-"));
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
    "testsrc2=size=480x270:rate=10",
    "-t",
    "2",
    "-an",
    "-c:v",
    "libvpx",
    clipPath,
  ],
  { windowsHide: true },
);
const clip = await readFile(clipPath);
const server = createServer((req, res) => {
  if (req.url.startsWith("/asset") || req.url.startsWith("/audio")) {
    res.writeHead(206, {
      "Content-Type": req.url.startsWith("/audio") ? "audio/mp4" : "video/webm",
      "Content-Length": clip.length,
      "Content-Range": `bytes 0-${clip.length - 1}/${clip.length}`,
    });
    res.end(clip);
    return;
  }
  if (req.url === "/playlist") {
    res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl" });
    res.end("#EXTM3U\n#EXT-X-ENDLIST");
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(
    "<!doctype html><title>Rava owned silent media fixture</title><style>body{background:#e8f2ed;font:18px system-ui}video{width:480px;height:270px;display:block;margin:20px}</style><h1>Local Blob and multiple-player fixture</h1><video controls muted></video><video controls muted></video>",
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const extensionPath = path.resolve("extensions/dist/chromium");
let context;
const checks = [];
const qaDirectory = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
await mkdir(qaDirectory, { recursive: true });
const extensionVersion = JSON.parse(
  await readFile("extensions/identity.json", "utf8"),
).version;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
    viewport: { width: 1100, height: 900 },
  });
  let worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const id = JSON.parse(await readFile("extensions/identity.json", "utf8"))
    .chromium.id;
  const page = await context.newPage();
  await page.goto(base);
  await page.evaluate(async () => {
    const blob = await (await fetch("/asset")).blob();
    const url = URL.createObjectURL(blob);
    for (const video of document.querySelectorAll("video")) {
      video.src = url;
      await video.play();
    }
    await fetch("/audio");
    await fetch("/playlist");
  });
  const overlay = page.locator("[data-rava-video]").first();
  await overlay
    .getByRole("button", { name: "↓ Download · Rava", exact: true })
    .click();
  await expect(
    overlay.getByLabel("Detected video source").locator("option"),
  ).toHaveCount(2);
  await overlay
    .getByLabel("Detected video source")
    .selectOption(`${base}/asset`);
  await overlay.getByLabel("Audio track").selectOption(`${base}/audio`);
  checks.push(
    "Actual HTTP 206 sources found behind Blob playback with two players; HLS MIME recognized without a file extension",
  );
  await worker.evaluate(() => {
    globalThis.sent = [];
    chrome.runtime.sendNativeMessage = async (_host, message) => {
      globalThis.sent.push(message);
      return message.type === "ping"
        ? {
            ok: true,
            version: "0.4.0",
            capabilities: ["download-preview-v1", "media-capture-v1"],
            media_available: true,
          }
        : { ok: true, id: "fixture", filename: "local.mkv" };
    };
  });
  await overlay
    .getByRole("button", { name: "Send to Rava", exact: true })
    .click();
  await expect(overlay.getByRole("status")).toContainText("Review and confirm");
  const sent = await worker.evaluate(() => globalThis.sent);
  assert.deepEqual(sent.at(-1).media, {
    kind: "split",
    audio_url: `${base}/audio`,
  });
  assert.equal(sent.at(-1).url, `${base}/asset`);
  assert.equal(sent.at(-1).filename, "Rava owned silent media fixture.mkv");
  checks.push(
    "Selected video and audio are sent together as one native review request, with no silent immediate download",
  );
  // A fresh worker must restore its own in-memory session cache, not depend on
  // globals left alive by a popup or DevTools.
  const cdp = await context.newCDPSession(page);
  const targets = await cdp.send("Target.getTargets");
  const target = targets.targetInfos.find(
    (t) => t.type === "service_worker" && t.url === worker.url(),
  );
  assert(target);
  await cdp.send("Target.closeTarget", { targetId: target.targetId });
  await overlay
    .getByRole("button", { name: "Refresh sources", exact: true })
    .click();
  await expect(
    overlay.getByLabel("Detected video source").locator("option"),
  ).toHaveCount(2);
  checks.push(
    "Observed media survives an actual extension service-worker restart via bounded session storage",
  );
  await page.evaluate(async () => {
    await fetch("/asset.webm");
    await fetch("/audio.m4a");
  });
  worker = context.serviceWorkers()[0];
  const previousInstance = await page
    .locator("[data-rava-video]:visible")
    .first()
    .getAttribute("data-rava-instance");
  await worker.evaluate(() => chrome.storage.session.remove("mediaCacheV3"));
  await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url?.startsWith("http://127.0.0.1:"));
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        globalThis.__ravaVideoCleanup?.();
        globalThis.__ravaVideoInstalled = true;
        const host = document.createElement("div");
        host.setAttribute("data-rava-video", "");
        host.textContent = "Extension context invalidated";
        document.documentElement.append(host);
      },
    });
  });
  const activeTargets = await cdp.send("Target.getTargets");
  const active = activeTargets.targetInfos.find(
    (t) => t.type === "service_worker" && t.url === worker.url(),
  );
  await cdp.send("Target.closeTarget", { targetId: active.targetId });
  const reconnect = await context.newPage();
  await reconnect.goto(`chrome-extension://${id}/popup.html`);
  const refreshed = page.locator("[data-rava-video]:visible").first();
  await expect
    .poll(() => refreshed.getAttribute("data-rava-instance"))
    .not.toBe(previousInstance);
  await expect(page.locator("[data-rava-video]:visible")).toHaveCount(2);
  await refreshed
    .getByRole("button", { name: "↓ Download · Rava", exact: true })
    .click();
  await expect
    .poll(() =>
      refreshed
        .getByLabel("Detected video source")
        .locator("option")
        .evaluateAll((options) => options.map((o) => o.value)),
    )
    .toContain(`${base}/asset.webm`);
  await refreshed.getByLabel("Audio track").selectOption(`${base}/audio.m4a`);
  checks.push(
    "A simulated legacy boolean/invalidated overlay plus an actual worker restart is repaired by opening the toolbar panel: live script reinjection hides stale overlays and restores resource-timing sources without navigation",
  );
  await page.screenshot({
    path: path.join(qaDirectory, `media-blob-browser-${extensionVersion}.png`),
    animations: "disabled",
  });
  await page.goto(`${base}/new-page`);
  await page.evaluate(() => {
    for (const v of document.querySelectorAll("video")) {
      v.style.background = "#345";
    }
  });
  const next = page.locator("[data-rava-video]").first();
  await next
    .getByRole("button", { name: "↓ Download · Rava", exact: true })
    .click();
  await expect(
    next.getByLabel("Detected video source").locator("option"),
  ).toHaveCount(0);
  checks.push(
    "Navigation clears prior page media, avoiding stale video selection",
  );
  const report = {
    extensionVersion,
    browser: "isolated real Chromium",
    native: "mocked explicitly; actual media transfer in Rust integration",
    media: "locally generated silent WebM only",
    checks,
    passed: true,
  };
  await writeFile(
    path.join(qaDirectory, `media-browser-result-${extensionVersion}.json`),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context?.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
