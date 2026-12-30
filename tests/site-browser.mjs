// Every web request is fulfilled/blocked locally. No real YouTube/LinkedIn or
// media bodies are fetched; this exercises MAIN-world extraction through Chrome.
import { chromium, expect } from "@playwright/test";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
await mkdir(".local", { recursive: true });
const root = await mkdtemp(path.resolve(".local/site-browser-"));
let context;
const sources = {
  video: "https://fixture.invalid/opaque-video",
  audio: "https://fixture.invalid/opaque-audio",
  combined: "https://fixture.invalid/combined.mp4",
};
const html = (data, linkedin = false) =>
  `<!doctype html><meta charset="utf-8"><title>Rava local player metadata fixture</title><style>body{background:#eef3f1;font:16px system-ui}video{display:block;width:480px;height:270px;background:#264b3e;margin:32px}</style><h1>Local player metadata fixture</h1><video controls></video>${linkedin ? `<code id="bpr-fixture" hidden>${JSON.stringify(data)}</code>` : `<script>window.ytInitialPlayerResponse=${JSON.stringify(data)}</script>`}`;
const checks = [];
const qaDirectory = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
await mkdir(qaDirectory, { recursive: true });
const version = JSON.parse(
  await readFile("extensions/identity.json", "utf8"),
).version;
let headProbes = 0,
  mediaGets = 0;
try {
  const ext = path.resolve("extensions/dist/chromium");
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    viewport: { width: 1100, height: 800 },
  });
  await context.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "dms.licdn.com") {
      if (route.request().method() === "HEAD") {
        headProbes++;
        return route.fulfill({
          status: 200,
          headers: { "Content-Type": "video/mp4", "Content-Length": "9000" },
        });
      }
      mediaGets++;
      return route.abort();
    }
    if (
      route.request().isNavigationRequest() &&
      u.hostname === "www.youtube.com"
    )
      return route.fulfill({
        contentType: "text/html",
        body: html({
          videoDetails: { videoId: "fixture" },
          streamingData: {
            formats: [
              {
                url: sources.combined,
                mimeType: "video/mp4",
                qualityLabel: "360p",
              },
            ],
            adaptiveFormats: [
              {
                url: sources.video,
                mimeType: "video/mp4",
                qualityLabel: "1080p",
                fps: 60,
                contentLength: "10485760",
                bitrate: 2500000,
              },
              {
                itag: 248,
                mimeType: "video/webm",
                qualityLabel: "1440p",
                height: 1440,
                fps: 60,
                signatureCipher: "not-decoded",
              },
              {
                url: sources.audio,
                mimeType: "audio/mp4",
                audioQuality: "medium",
              },
            ],
          },
        }),
      });
    if (
      route.request().isNavigationRequest() &&
      u.hostname === "www.linkedin.com"
    )
      return route.fulfill({
        contentType: "text/html",
        body:
          html(
            {
              data: {
                progressiveStreams: [
                  {
                    mimeType: "video/mp4",
                    streamingLocations: [{ url: sources.video }],
                  },
                ],
              },
            },
            true,
          ) +
          '<script type="application/ld+json">{"@type":"VideoObject","contentUrl":"https://dms.licdn.com/playlist/vid/v2/fixture"}</script>',
      });
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto("https://www.youtube.com/watch?v=fixture");
  const box = page.locator("[data-rava-video]:visible").first();
  await box
    .getByRole("button", { name: "↓ Download · Rava", exact: true })
    .click();
  await expect(
    box.getByLabel("Detected video source").locator("option"),
  ).toHaveCount(3);
  await box.getByLabel("Detected video source").selectOption("unavailable:248");
  await expect(
    box.getByRole("button", { name: "Send to Rava", exact: true }),
  ).toBeDisabled();
  await expect(box.getByRole("status")).toContainText(
    "No reusable download URL",
  );
  await box.getByLabel("Detected video source").selectOption(sources.video);
  await expect(
    box.getByRole("button", { name: "Send to Rava", exact: true }),
  ).toBeEnabled();
  await expect(box.locator("[data-rava-quality-info]")).toContainText("60 fps");
  await expect(box.locator("[data-rava-quality-info]")).toContainText(
    "10.0 MiB",
  );
  await page.screenshot({
    path: path.join(qaDirectory, `site-quality-picker-${version}.png`),
  });
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    globalThis.qualityRequests = [];
    chrome.runtime.sendNativeMessage = async (_host, message) => {
      globalThis.qualityRequests.push(message);
      return message.type === "ping"
        ? {
            ok: true,
            capabilities: ["download-preview-v1", "media-capture-v1"],
            media_available: true,
          }
        : { ok: true, filename: "quality.mkv" };
    };
  });
  await box.getByRole("button", { name: "Send to Rava", exact: true }).click();
  await expect
    .poll(() =>
      worker.evaluate(() =>
        globalThis.qualityRequests.some((m) => m.type === "prepare"),
      ),
    )
    .toBe(true);
  const request = await worker.evaluate(() =>
    globalThis.qualityRequests.find((m) => m.type === "prepare"),
  );
  if (
    request.url !== sources.video ||
    request.media?.audio_url !== sources.audio ||
    !request.filename.endsWith(" - 1080p.mkv")
  )
    throw Error(
      "Selected quality/audio must reach one review request with the resolution in its filename",
    );
  checks.push(
    "Selected resolution and matching audio reach one native review request; generated filename includes the selected quality",
  );
  await expect(box.getByLabel("Audio track")).toHaveValue(sources.audio);
  await box.getByLabel("Detected video source").selectOption(sources.combined);
  await expect(box.getByLabel("Audio track")).toHaveValue("");
  checks.push(
    "Actual MAIN-world player metadata produces combined video plus separate video/audio, without DOM/performance/network media URLs; combined format does not add another audio track",
  );
  checks.push(
    "All reported quality variants are selectable; unsupported transport is labeled and cannot be sent; selecting a found 1080p60 source shows size/frame rate and enables handoff",
  );
  await page.evaluate(() => {
    history.pushState(null, "", "/watch?v=unsupported");
    window.ytInitialPlayerResponse = {
      videoDetails: { videoId: "unsupported" },
      streamingData: {
        serverAbrStreamingUrl: "https://fixture.invalid/unused",
        adaptiveFormats: [
          { signatureCipher: "not-decoded", mimeType: "video/mp4" },
        ],
      },
    };
  });
  await expect(async () => {
    await box
      .getByRole("button", { name: "Refresh sources", exact: true })
      .click();
    await expect(box.getByRole("status")).toContainText(
      "signature-wrapped formats: 1",
    );
  }).toPass();
  await expect(
    box.getByRole("button", { name: "Send to Rava", exact: true }),
  ).toBeDisabled();
  checks.push(
    "YouTube SPA navigation clears old sources and reports the observed SABR/cipher-only limitation without a fake downloadable link",
  );
  await page.screenshot({
    path: path.join(qaDirectory, `site-player-limitation-${version}.png`),
  });
  await page.goto("https://www.linkedin.com/feed/update/fixture");
  const linked = page.locator("[data-rava-video]:visible").first();
  await linked
    .getByRole("button", { name: "↓ Download · Rava", exact: true })
    .click();
  await expect(
    linked.getByLabel("Detected video source").locator("option"),
  ).toHaveCount(2);
  await expect
    .poll(() =>
      linked
        .getByLabel("Detected video source")
        .locator("option")
        .evaluateAll((o) => o.map((x) => x.value)),
    )
    .toContain("https://dms.licdn.com/playlist/vid/v2/fixture");
  if (headProbes !== 1 || mediaGets !== 0)
    throw Error("Opaque LinkedIn source must be probed by HEAD only");
  checks.push(
    "LinkedIn streamingLocations inherits video MIME; opaque JSON-LD contentUrl is classified by HEAD as MP4, with no media GET",
  );
  const report = {
    extensionVersion: JSON.parse(
      await readFile("extensions/identity.json", "utf8"),
    ).version,
    browser: "real isolated Chromium",
    websites: "fully local synthetic fixtures; all external requests blocked",
    checks,
    passed: true,
  };
  await writeFile(
    path.join(qaDirectory, `site-browser-result-${version}.json`),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context?.close();
}
