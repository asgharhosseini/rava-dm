// Isolated Chromium profile + real installed Windows native host. The video is
// generated locally without audio; no external media or personal tabs are used.
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
await mkdir(".local", { recursive: true });
await mkdir("docs/qa", { recursive: true });
const root = await mkdtemp(path.resolve(".local/extension-test-"));
await mkdir(path.join(root, "data"), { recursive: true });
await writeFile(
  path.join(root, "data/native-host.json"),
  JSON.stringify({
    allowed_origins: ["chrome-extension://pflndnpfhbbcdhpfedfhcflboddfpojp/"],
  }),
);
const videoPath = path.join(root, "silent.webm");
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
    videoPath,
  ],
  { windowsHide: true },
);
const clip = await readFile(videoPath);
const data = Buffer.alloc(512 * 1024, 73);
const server = createServer((req, res) => {
  if (req.url.startsWith("/file")) {
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2]
      ? Math.min(Number(range[2]), data.length - 1)
      : data.length - 1;
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "text/plain",
      "Content-Disposition": "attachment",
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ETag: '"rava-test-file"',
      ...(range
        ? { "Content-Range": `bytes ${start}-${end}/${data.length}` }
        : {}),
    });
    let offset = start;
    const timer = setInterval(() => {
      if (offset > end) {
        clearInterval(timer);
        res.end();
      } else {
        res.write(data.subarray(offset, Math.min(end + 1, offset + 8192)));
        offset += 8192;
      }
    }, 15);
    res.on("close", () => clearInterval(timer));
    return;
  }
  if (req.url.startsWith("/silent.webm")) {
    res.writeHead(200, {
      "Content-Type": "video/webm",
      "Content-Length": clip.length,
    });
    res.end(clip);
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(
    `<!doctype html><meta charset="utf-8"><title>Rava owned silent video fixture</title><style>body{background:#f2f4f4;color:#26322f;font:16px system-ui;margin:32px}.player{width:480px;position:relative}video{width:480px;height:270px;background:#172d26}a,button{display:inline-block;margin:12px;padding:12px}</style><h1>Rava · silent test video</h1><p>Generated locally. No external media.</p><div class="player"><video controls muted loop src="/silent.webm"></video><button onclick="this.parentElement.requestFullscreen()">Full screen</button></div><a href="/file?name=captured" download>Captured file</a><a href="/file?name=fallback" download>Fallback file</a><a href="/file?name=excluded" download>Excluded file</a>`,
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const extensionPath = path.resolve("extensions/dist/chromium");
let context;
const report = {
  profile: "isolated; no personal Chrome data",
  media: "locally generated silent WebM",
  checks: [],
};
const wait = async (fn, description) => {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(description);
};
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: "chromium",
    headless: true,
    env: { ...process.env, RAVA_DATA_DIR: path.join(root, "data") },
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
    viewport: { width: 1100, height: 900 },
    acceptDownloads: true,
  });
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker", { timeout: 20000 }));
  const id = worker.url().split("/")[2];
  assert.equal(id, "pflndnpfhbbcdhpfedfhcflboddfpojp");
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup
    .getByRole("button", { name: "Check connection", exact: true })
    .click();
  await popup.waitForTimeout(1000);
  console.log(
    "Native connection result:",
    await popup.locator("#message").textContent(),
  );
  await wait(
    async () =>
      (await popup.locator("#status").textContent()).startsWith("Connected"),
    "Native connection failed",
  );
  report.nativeVersion = await popup.locator("#status").textContent();
  report.checks.push("Real native messaging ping");
  await popup.locator("#capture").check();
  const page = await context.newPage();
  await page.goto(base);
  await worker.evaluate(() => chrome.storage.local.set({ capture: false }));
  await page.getByRole("link", { name: "Excluded file", exact: true }).click();
  await page.waitForTimeout(1500);
  console.log(
    "Baseline download:",
    await worker.evaluate(async () =>
      (await chrome.downloads.search({})).map(({ state, error, url }) => ({
        state,
        error,
        url,
      })),
    ),
  );
  await worker.evaluate(() => chrome.storage.local.set({ capture: true }));
  await page.locator("video").evaluate((video) => video.play());
  const button = page
    .locator("[data-rava-video]")
    .getByRole("button", { name: "↓ Download · Rava", exact: true });
  await button.waitFor();
  await button.click();
  await page
    .locator("[data-rava-video]")
    .getByRole("button", { name: "Send to Rava", exact: true })
    .click();
  await wait(
    async () =>
      (
        await page
          .locator("[data-rava-video]")
          .getByRole("status")
          .textContent()
      ).startsWith("Queued:"),
    "Video did not reach native host",
  );
  await page.screenshot({ path: "docs/qa/extension-video-native.png" });
  report.checks.push("Direct silent video queued through real native host");
  const placement = await page.evaluate(() => {
    const video = document.querySelector("video").getBoundingClientRect();
    const button = document
      .querySelector("[data-rava-video]")
      .shadowRoot.querySelector("button")
      .getBoundingClientRect();
    return {
      inside: button.right <= video.right && button.left >= video.left,
      top: button.top >= video.top && button.top < video.top + 50,
    };
  });
  assert.equal(placement.inside && placement.top, true);
  const list = () =>
    JSON.parse(
      execFileSync(
        path.resolve("target/release/rava-cli.exe"),
        ["--data-dir", path.join(root, "data"), "list"],
        { encoding: "utf8", windowsHide: true },
      ),
    );
  assert.equal(list().length, 1);
  await page.getByRole("link", { name: "Captured file", exact: true }).click();
  await page.waitForTimeout(1000);
  console.log(
    "Capture diagnostic:",
    await worker.evaluate(async () => ({
      settings: await chrome.storage.local.get(["capture", "lastResult"]),
      downloads: (await chrome.downloads.search({})).map(
        ({ state, paused, error, url }) => ({ state, paused, error, url }),
      ),
    })),
  );
  await wait(async () => list().length === 2, "Automatic capture not accepted");
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) =>
            d.url.includes("name=captured") &&
            d.state === "interrupted" &&
            d.error === "USER_CANCELED",
        ),
      ),
    "Browser file not cancelled after ACK",
  );
  report.checks.push(
    "Real automatic capture queues one job and cancels browser after native ACK",
  );
  // Failure injection tests the fallback in the actual worker. Native success
  // above is real; this deliberately simulated failure is separately labeled.
  await worker.evaluate(() => {
    globalThis.nativeFailureCalls = 0;
    chrome.runtime.sendNativeMessage = async () => {
      globalThis.nativeFailureCalls++;
      throw new Error("test: host unavailable");
    };
  });
  await page.getByRole("link", { name: "Fallback file", exact: true }).click();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=fallback") && d.state === "complete",
        ),
      ),
    "Fallback browser file not resumed",
  );
  assert.equal(list().length, 2);
  report.checks.push("Injected native failure resumes real browser transfer");
  const nativeAttempts = await worker.evaluate(
    () => globalThis.nativeFailureCalls,
  );
  await worker.evaluate(() =>
    chrome.storage.local.set({ excludedSites: ["127.0.0.1"] }),
  );
  await page.getByRole("link", { name: "Excluded file", exact: true }).click();
  await wait(
    () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({})).some(
          (d) => d.url.includes("name=excluded") && d.state === "complete",
        ),
      ),
    "Excluded file was intercepted",
  );
  assert.equal(list().length, 2);
  report.checks.push("Excluded host remains a browser download");
  assert.equal(
    await worker.evaluate(() => globalThis.nativeFailureCalls),
    nativeAttempts,
  );
  await worker.evaluate(() => chrome.storage.local.set({ excludedSites: [] }));
  await page.evaluate(() => {
    const video = document.createElement("video");
    video.controls = true;
    video.muted = true;
    video.src = "/silent.webm?second";
    document.body.append(video);
  });
  await wait(
    () =>
      page
        .locator("[data-rava-video]")
        .count()
        .then((n) => n === 2),
    "Dynamic player not discovered",
  );
  await page.evaluate(() => document.querySelectorAll("video")[1].remove());
  await wait(
    () =>
      page
        .locator("[data-rava-video]")
        .count()
        .then((n) => n === 1),
    "Detached player was not cleaned",
  );
  report.checks.push("Dynamic/multiple player attachment and cleanup");
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await wait(
    () =>
      page.evaluate(() =>
        Boolean(document.fullscreenElement?.querySelector("[data-rava-video]")),
      ),
    "Overlay missing from fullscreen container",
  );
  report.checks.push("Fullscreen container overlay");
  await page.screenshot({ path: "docs/qa/extension-video-fullscreen.png" });
  await page.evaluate(() => document.exitFullscreen());
  await page.evaluate((base) => {
    const frame = document.createElement("iframe");
    frame.src = base + "/frame";
    frame.style.cssText = "width:600px;height:450px";
    document.body.append(frame);
  }, base);
  await page.frameLocator("iframe").locator("[data-rava-video]").waitFor();
  report.checks.push("Permitted iframe video overlay");
  report.status = "pass";
  await writeFile(
    "docs/qa/extension-browser-result.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
