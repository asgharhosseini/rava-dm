import { HOST, validUrl, normalizeLinks } from "./protocol.js";

const browserApi = globalThis.browser ?? globalThis.chrome;
const inFlight = new Set();
const defaultState = { capture: false };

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
  // Only the extension's own popup can ask the native host to act.
  const expected = browserApi.runtime.getURL("popup.html");
  if (sender.id !== browserApi.runtime.id || sender.url !== expected)
    return false;
  const handle = async () => {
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
  const { capture } = await browserApi.storage.local.get("capture");
  if (!capture) return;
  inFlight.add(item.id);
  try {
    // Cancel the browser only after durable acceptance by the native host.
    await add(item.finalUrl || item.url, { referer: item.referrer });
    await browserApi.downloads.cancel(item.id);
  } catch (error) {
    await browserApi.storage.local.set({
      lastResult: `Browser download retained: ${String(error.message || error)}`,
    });
  } finally {
    inFlight.delete(item.id);
  }
});
