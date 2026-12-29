import { HOST, validUrl, normalizeLinks } from "./protocol.js";
import { excluded, captureDownload, mediaCandidate } from "./capture.js";

const browserApi = globalThis.browser ?? globalThis.chrome;
const inFlight = new Set();
const defaultState = { capture: false };
const media = new Map();

browserApi.tabs.onRemoved.addListener((tabId) => media.delete(tabId));
browserApi.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading") media.delete(tabId);
});
// Response metadata only: no bodies, cookies, credentials or browsing log.
browserApi.webRequest.onHeadersReceived.addListener(
  async (details) => {
    if (details.tabId < 0 || details.incognito || !validUrl(details.url))
      return;
    if (!mediaCandidate(details)) return;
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
    const frames = media.get(details.tabId) || new Map();
    const sources = frames.get(details.frameId) || new Set();
    sources.add(details.url);
    if (sources.size > 24) sources.delete(sources.values().next().value);
    frames.set(details.frameId, sources);
    if (frames.size > 32) frames.delete(frames.keys().next().value);
    media.set(details.tabId, frames);
    if (media.size > 100) media.delete(media.keys().next().value);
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
  const message = { type: "add", url };
  if (validUrl(context.referer)) message.referer = context.referer;
  const result = await native(message);
  await browserApi.action.setBadgeBackgroundColor({ color: "#147d64" });
  await browserApi.action.setBadgeText({ text: "✓" });
  await browserApi.storage.local.set({
    lastResult: `Queued: ${result.filename}`,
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

browserApi.runtime.onInstalled.addListener(async () => {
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
});

browserApi.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === "rava-link")
      await add(info.linkUrl || info.srcUrl, { referer: info.pageUrl });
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
      if (message?.type === "media-sources")
        return {
          ok: true,
          sources: [
            ...(media.get(sender.tab.id)?.get(sender.frameId)?.values() || []),
          ],
        };
      if (message?.type === "video-add")
        return add(message.url, { referer: sender.url });
      throw new Error("Unknown video command.");
    }
    switch (message?.type) {
      case "ping":
        return native({ type: "ping" });
      case "add":
        return add(message.url);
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
  try {
    await captureDownload(browserApi.downloads, item, (current) =>
      add(current.finalUrl || current.url, { referer: current.referrer }),
    );
  } catch (error) {
    await browserApi.storage.local.set({
      lastResult: `Browser download retained: ${String(error.message || error)}`,
    });
  } finally {
    inFlight.delete(item.id);
  }
});
