import { HOST, validUrl, normalizeLinks } from "./protocol.js";
import { excluded, captureDownload, awaitReview } from "./capture.js";
import { mediaSource, mediaHint, availableSources } from "./media.js";
import { readSiteSources } from "./site-sources.js";

const browserApi = globalThis.browser ?? globalThis.chrome;
const inFlight = new Set();
const defaultState = { capture: false };
const media = new Map();
const navigation = new Map();
const mediaReady = browserApi.storage.session.get("mediaCacheV3").then((s) => {
  // V2 could contain rewritten range URLs. Do not revive those after an update.
  for (const [tab, frames] of s.mediaCacheV3 || [])
    media.set(
      tab,
      new Map(frames.map(([id, sources]) => [id, availableSources(sources)])),
    );
});
let mediaOperations = Promise.resolve();
function updateMedia(action) {
  const result = mediaOperations
    .catch(() => {})
    .then(async () => {
      await mediaReady;
      const value = action();
      // At most 256 URLs, held in memory-only session storage across worker naps.
      let count = [...media.values()].reduce(
        (n, frames) =>
          n + [...frames.values()].reduce((n, a) => n + a.length, 0),
        0,
      );
      while (count > 256 && media.size) {
        const first = media.keys().next().value;
        const frames = media.get(first);
        count -= [...frames.values()].reduce((n, a) => n + a.length, 0);
        media.delete(first);
      }
      await browserApi.storage.session.set({
        mediaCacheV3: [...media].map(([tab, frames]) => [tab, [...frames]]),
      });
      return value;
    });
  mediaOperations = result;
  return result;
}

browserApi.tabs.onRemoved.addListener((tabId) => {
  navigation.set(tabId, (navigation.get(tabId) || 0) + 1);
  void updateMedia(() => media.delete(tabId)).catch(() => {});
});
browserApi.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading" || change.url) {
    navigation.set(tabId, (navigation.get(tabId) || 0) + 1);
    void updateMedia(() => media.delete(tabId)).catch(() => {});
  }
});
// Response metadata only: no bodies, cookies, credentials or browsing log.
const pendingMedia = new Set();
async function recordMedia(details) {
  if (details.tabId < 0 || details.incognito || !validUrl(details.url)) return;
  const candidate = mediaSource(details);
  if (!candidate) return;
  const epoch = navigation.get(details.tabId);
  const { excludedSites = [], videoButtons = true } =
    await browserApi.storage.local.get(["excludedSites", "videoButtons"]);
  if (
    !videoButtons ||
    excluded(
      details.initiator || details.documentUrl || details.url,
      excludedSites,
    ) ||
    excluded(details.url, excludedSites)
  )
    return;
  await updateMedia(() => {
    if (navigation.get(details.tabId) !== epoch) return;
    const frames = media.get(details.tabId) || new Map();
    const sources = availableSources(frames.get(details.frameId) || []).filter(
      (s) => s.url !== candidate.url,
    );
    sources.push(candidate);
    frames.set(details.frameId, sources.slice(-64));
    if (frames.size > 8) frames.delete(frames.keys().next().value);
    media.set(details.tabId, frames);
  }).catch(() => {});
}
browserApi.webRequest.onHeadersReceived.addListener(
  (details) => {
    const operation = recordMedia(details);
    pendingMedia.add(operation);
    void operation
      .finally(() => pendingMedia.delete(operation))
      .catch(() => {});
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["responseHeaders"],
);

async function native(message) {
  const result = await browserApi.runtime.sendNativeMessage(HOST, message);
  if (!result?.ok)
    throw new Error(
      result?.error || "The desktop app did not accept the request.",
    );
  return result;
}

async function add(url, context = {}) {
  if (!validUrl(url))
    throw new Error(
      "Only HTTP and HTTPS links without credentials are supported.",
    );
  const support = await native({ type: "ping" });
  if (!support.capabilities?.includes("download-preview-v1"))
    throw new Error(
      "Update the Rava desktop app to 0.3.0 to review downloads before starting.",
    );
  const message = { type: "prepare", url, capture: context.capture === true };
  if (context.media) {
    if (!support.capabilities?.includes("media-capture-v1"))
      throw Error(
        "Update Rava to 0.4.0 for streaming video and audio/video merging.",
      );
    if (!support.media_available)
      throw Error(
        "FFmpeg is required. Install FFmpeg, then restart Rava and Chrome.",
      );
    message.media = context.media;
  }
  if (context.filename) message.filename = context.filename;
  if (support.capabilities?.includes("smart-names-v1")) {
    if (context.filename) message.filename_is_suggestion = true;
    if (typeof context.pageTitle === "string")
      message.page_title = context.pageTitle.slice(0, 2000);
    if (typeof context.mediaTitle === "string")
      message.media_title = context.mediaTitle.slice(0, 2000);
  }
  if (context.userAgent) message.user_agent = context.userAgent;
  if (validUrl(context.referer)) message.referer = context.referer;
  const result = await native(message);
  await browserApi.action.setBadgeBackgroundColor({ color: "#147d64" });
  await browserApi.action.setBadgeText({ text: "✓" });
  await browserApi.storage.local.set({
    lastResult: "Open Rava to review and confirm the download.",
  });
  return result;
}

async function pageLinks(tabId) {
  const results = await browserApi.scripting.executeScript({
    target: { tabId },
    func: () =>
      [
        ...document.querySelectorAll(
          "a[href],video[src],audio[src],video source[src],audio source[src]",
        ),
      ].map((element) => element.href || element.src),
  });
  return normalizeLinks(
    results.flatMap((result) =>
      Array.isArray(result.result) ? result.result : [],
    ),
  );
}

async function reattachVideos() {
  const { videoButtons = true, excludedSites = [] } =
    await browserApi.storage.local.get(["videoButtons", "excludedSites"]);
  if (videoButtons) {
    const tabs = await browserApi.tabs.query({});
    const outcomes = await Promise.allSettled(
      tabs
        .filter(
          (tab) =>
            tab.id !== undefined &&
            !tab.incognito &&
            validUrl(tab.url) &&
            !excluded(tab.url, excludedSites),
        )
        .map((tab) =>
          browserApi.scripting.executeScript({
            target: { tabId: tab.id, allFrames: true },
            files: ["video.js"],
          }),
        ),
    );
    return {
      attached: outcomes.filter((r) => r.status === "fulfilled").length,
    };
  }
  return { attached: 0 };
}

browserApi.runtime.onInstalled.addListener(async () => {
  browserApi.alarms.create("rava-review-recovery", { periodInMinutes: 0.5 });
  const state = await browserApi.storage.local.get("capture");
  if (state.capture === undefined)
    await browserApi.storage.local.set(defaultState);
  await browserApi.contextMenus.removeAll();
  browserApi.contextMenus.create({
    id: "rava-link",
    title: "Download with Rava",
    contexts: ["link", "video", "audio"],
    targetUrlPatterns: ["http://*/*", "https://*/*"],
  });
  browserApi.contextMenus.create({
    id: "rava-page",
    title: "Choose page links in Rava",
    contexts: ["page"],
  });
  await reattachVideos();
});

browserApi.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === "rava-link")
      await add(info.linkUrl || info.srcUrl, {
        referer: info.pageUrl,
        pageTitle: tab?.title,
      });
    else if (info.menuItemId === "rava-page" && tab?.id) {
      const links = await pageLinks(tab.id);
      await browserApi.storage.session.set({ discoveredLinks: links });
      await browserApi.action.setBadgeText({ text: String(links.length) });
      await browserApi.storage.local.set({
        lastResult: `${links.length} links found. Open the Rava extension to choose.`,
      });
      // Opening the popup is restricted on some browser versions; the badge is the fallback.
      try {
        await browserApi.action.openPopup();
      } catch {
        /* User can open the toolbar popup. */
      }
    }
  } catch (error) {
    await browserApi.storage.local.set({
      lastResult: String(error.message || error),
    });
    await browserApi.action.setBadgeBackgroundColor({ color: "#a54c3c" });
    await browserApi.action.setBadgeText({ text: "!" });
  }
});

browserApi.runtime.onMessage.addListener((message, sender, respond) => {
  const expected = browserApi.runtime.getURL("popup.html");
  const popup = sender.url === expected;
  const content =
    sender.tab?.id !== undefined &&
    !sender.tab.incognito &&
    validUrl(sender.url);
  if (sender.id !== browserApi.runtime.id || (!popup && !content)) return false;
  const handle = async () => {
    if (content) {
      const { excludedSites = [], videoButtons = true } =
        await browserApi.storage.local.get(["excludedSites", "videoButtons"]);
      if (!videoButtons || excluded(sender.url, excludedSites))
        return { ok: true, disabled: true, sources: [] };
      if (message?.type === "media-sources") {
        await Promise.allSettled([...pendingMedia]);
        await mediaOperations.catch(() => {});
        await mediaReady;
        let player;
        const pageHost = new URL(sender.url).hostname;
        if (
          Array.isArray(message.hints) &&
          /(^|\.)(youtube\.com|linkedin\.com)$/.test(pageHost)
        ) {
          try {
            const [frame] = await browserApi.scripting.executeScript({
              target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] },
              world: "MAIN",
              func: readSiteSources,
            });
            if (
              !sender.documentId ||
              !frame.documentId ||
              sender.documentId === frame.documentId
            ) {
              player = frame.result;
              // Some LinkedIn JSON-LD URLs have no extension and are actual MP4
              // despite a /playlist/ path. HEAD classifies them without bodies.
              const probes = (player?.sources || [])
                .filter((s) => s.needs_probe)
                .slice(0, 8);
              await Promise.allSettled(
                probes.map(async (s) => {
                  try {
                    const u = new URL(s.url);
                    if (
                      u.hostname !== "dms.licdn.com" ||
                      u.protocol !== "https:"
                    )
                      return;
                    const r = await fetch(s.url, {
                      method: "HEAD",
                      credentials: "omit",
                      signal: AbortSignal.timeout(6000),
                    });
                    if (r.ok) {
                      s.mime = r.headers.get("content-type") || "";
                      s.needs_probe = false;
                    } else player.status = `metadata-head-http-${r.status}`;
                  } catch {
                    player.status = "metadata-head-unavailable";
                  }
                }),
              );
              const found = (player?.sources || [])
                .slice(0, 64)
                .map((s) => {
                  const candidate = mediaSource({
                    url: s.url,
                    statusCode: 200,
                    method: "GET",
                    documentId: sender.documentId,
                    responseHeaders: [{ name: "Content-Type", value: s.mime }],
                  });
                  return candidate
                    ? {
                        ...candidate,
                        label: String(s.label || "").slice(0, 80),
                        has_audio: s.has_audio === true,
                        group: String(s.group || candidate.group).slice(0, 100),
                      }
                    : null;
                })
                .filter((s) => s && !excluded(s.url, excludedSites));
              if (found.length)
                await updateMedia(() => {
                  const frames = media.get(sender.tab.id) || new Map();
                  const sources = availableSources(
                    frames.get(sender.frameId) || [],
                    sender.documentId,
                  ).filter((s) => !found.some((f) => f.url === s.url));
                  frames.set(sender.frameId, [...sources, ...found].slice(-64));
                  media.set(sender.tab.id, frames);
                });
            }
          } catch {
            player = { site: pageHost, status: "player-read-failed" };
          }
        }
        if (Array.isArray(message.hints)) {
          const hints = message.hints
            .slice(-64)
            .map((h) => mediaHint(h, sender.documentId))
            .filter((s) => s && !excluded(s.url, excludedSites));
          if (hints.length)
            await updateMedia(() => {
              const frames = media.get(sender.tab.id) || new Map();
              const sources = availableSources(
                frames.get(sender.frameId) || [],
                sender.documentId,
              );
              for (const hint of hints)
                if (!sources.some((s) => s.url === hint.url))
                  sources.push(hint);
              frames.set(sender.frameId, sources.slice(-64));
              media.set(sender.tab.id, frames);
            });
        }
        return {
          ok: true,
          player: player
            ? {
                site: player.site,
                status: player.status,
                direct: player.sources?.length || 0,
                ciphered: player.ciphered || 0,
                sabr: player.sabr === true,
                protected: player.protected === true,
                qualities: (player.qualities || []).slice(0, 128).map((q) => {
                  const source =
                    typeof q.url === "string"
                      ? mediaSource({
                          url: q.url,
                          statusCode: 200,
                          responseHeaders: [
                            {
                              name: "Content-Type",
                              value: String(q.mime || ""),
                            },
                          ],
                        })
                      : null;
                  return {
                    id: String(q.id || "").slice(0, 64),
                    label: String(q.label || "Video").slice(0, 40),
                    height: Math.max(0, Math.min(16384, Number(q.height) || 0)),
                    fps: Math.max(0, Math.min(240, Number(q.fps) || 0)),
                    mime: String(q.mime || "").slice(0, 80),
                    codec: String(q.codec || "").slice(0, 60),
                    bitrate: Math.max(0, Number(q.bitrate) || 0),
                    bytes: Math.max(0, Number(q.bytes) || 0),
                    has_audio: q.has_audio === true,
                    reason: String(q.reason || "").slice(0, 80),
                    url:
                      source && !excluded(source.url, excludedSites)
                        ? source.url
                        : undefined,
                  };
                }),
              }
            : undefined,
          sources: availableSources(
            media.get(sender.tab.id)?.get(sender.frameId) || [],
            sender.documentId,
          ),
        };
      }
      if (message?.type === "video-add") {
        await Promise.allSettled([...pendingMedia]);
        await mediaOperations.catch(() => {});
        await mediaReady;
        const observed = availableSources(
          media.get(sender.tab.id)?.get(sender.frameId) || [],
          sender.documentId,
        );
        const video = observed.find(
          (s) => s.url === message.url && s.kind !== "audio",
        );
        let selection;
        if (message.media) {
          if (!video)
            throw Error(
              "This stream is no longer available. Play the video again and refresh its sources.",
            );
          if (message.media.kind === "split" && video.kind === "video") {
            if (
              !observed.some(
                (s) => s.kind === "audio" && s.url === message.media.audio_url,
              )
            )
              throw Error(
                "Play the video with sound to detect its audio track.",
              );
            selection = { kind: "split", audio_url: message.media.audio_url };
          } else if (
            ["hls", "dash"].includes(video.kind) &&
            message.media.kind === video.kind
          )
            selection = { kind: video.kind };
          else throw Error("Invalid streaming source selection.");
        }
        const rawTitle =
          typeof message.title === "string"
            ? message.title
                .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
                .trim()
                .slice(0, 120)
            : "";
        let title = "";
        for (const character of rawTitle) {
          if (new TextEncoder().encode(title + character).length > 140) break;
          title += character;
        }
        const ext = selection
          ? "mkv"
          : /webm/i.test(video?.mime || message.url)
            ? "webm"
            : /ogg/i.test(video?.mime || "")
              ? "ogv"
              : "mp4";
        return add(message.url, {
          referer: sender.url,
          pageTitle: sender.tab?.title || message.title,
          mediaTitle: message.mediaTitle || message.title,
          media: selection,
          filename: `${title || "video"}${/^\d{3,5}p(?:\d{2,3})?$/.test(video?.label || "") ? ` - ${video.label}` : ""}.${ext}`,
          userAgent: navigator.userAgent,
        });
      }
      throw new Error("Unknown video command.");
    }
    switch (message?.type) {
      case "reattach-videos":
        return { ok: true, ...(await reattachVideos()) };
      case "ping":
        return native({ type: "ping" });
      case "add": {
        const [tab] = await browserApi.tabs.query({
          active: true,
          currentWindow: true,
        });
        return add(message.url, { pageTitle: tab?.title });
      }
      case "discover": {
        const [tab] = await browserApi.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (!tab?.id || !validUrl(tab.url))
          throw new Error("Open an HTTP or HTTPS web page first.");
        const links = await pageLinks(tab.id);
        await browserApi.storage.session.set({ discoveredLinks: links });
        return { ok: true, links };
      }
      default:
        throw new Error("Unknown extension command.");
    }
  };
  handle().then(respond, (error) =>
    respond({ ok: false, error: String(error.message || error) }),
  );
  return true;
});

browserApi.downloads.onCreated.addListener(async (item) => {
  if (
    item.incognito ||
    !validUrl(item.finalUrl || item.url) ||
    inFlight.has(item.id)
  )
    return;
  const { capture, excludedSites = [] } = await browserApi.storage.local.get([
    "capture",
    "excludedSites",
  ]);
  if (
    !capture ||
    excluded(item.referrer || item.finalUrl || item.url, excludedSites) ||
    excluded(item.finalUrl || item.url, excludedSites)
  )
    return;
  inFlight.add(item.id);
  let succeeded = false;
  try {
    await saveHold(item.id, {
      expires_at: Math.floor(Date.now() / 1000) + 130,
    });
    await captureDownload(browserApi.downloads, item, async (current) => {
      let page;
      if (validUrl(current.referrer)) {
        try {
          page = (await browserApi.tabs.query({})).find(
            (tab) => !tab.incognito && tab.url === current.referrer,
          );
        } catch {
          /* Naming can use the original filename. */
        }
      }
      const ticket = await add(current.finalUrl || current.url, {
        referer: current.referrer,
        pageTitle: page?.title,
        filename: current.filename?.split(/[\\/]/).pop(),
        capture: true,
      });
      await saveHold(item.id, { id: ticket.id, expires_at: ticket.expires_at });
      return awaitReview(native, ticket);
    });
    succeeded = true;
  } catch (error) {
    await browserApi.storage.local.set({
      lastResult: `Browser download retained: ${String(error.message || error)}`,
    });
  } finally {
    inFlight.delete(item.id);
    if (succeeded) await saveHold(item.id, null);
    else void recover();
  }
});

// Persist only held download/request IDs until the confirmation transaction
// finishes. The alarm recovers browser pauses after a worker/browser restart.
let holds = {};
const holdsReady = browserApi.storage.local.get("captureHolds").then((s) => {
  holds = s.captureHolds || {};
});
let persistence = Promise.resolve();
async function saveHold(id, value) {
  await holdsReady;
  if (value) holds[id] = value;
  else delete holds[id];
  persistence = persistence
    .catch(() => {})
    .then(() => browserApi.storage.local.set({ captureHolds: { ...holds } }));
  await persistence;
}
async function recover() {
  await holdsReady;
  for (const [id, hold] of Object.entries(holds)) {
    if (inFlight.has(Number(id)) || Date.now() / 1000 < hold.expires_at)
      continue;
    try {
      const [download] = await browserApi.downloads.search({ id: Number(id) });
      if (hold.id) {
        const state = await native({ type: "status", id: hold.id });
        if (state.state === "activated") {
          if (download?.state === "in_progress")
            await browserApi.downloads.cancel(Number(id));
        } else if (
          state.state === "committed" &&
          download?.state === "interrupted" &&
          download.error === "USER_CANCELED"
        ) {
          await native({ type: "activate", id: hold.id });
        } else {
          await native({ type: "abort", id: hold.id });
          if (download?.state === "in_progress" && download.paused)
            await browserApi.downloads.resume(Number(id));
        }
      } else if (download?.state === "in_progress" && download.paused)
        await browserApi.downloads.resume(Number(id));
      await saveHold(id, null);
    } catch {
      /* Keep the hold for another retry; never guess activation state. */
    }
  }
}
browserApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "rava-review-recovery") void recover();
});
browserApi.runtime.onStartup.addListener(() => {
  browserApi.alarms.create("rava-review-recovery", { periodInMinutes: 0.5 });
  void recover();
});
void recover();
