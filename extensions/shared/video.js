(() => {
  if (globalThis.__ravaVideoInstalled) return;
  globalThis.__ravaVideoInstalled = true;
  const api = globalThis.browser ?? globalThis.chrome;
  const entries = new Map();
  let scheduled = 0;
  let stopped = false;
  const http = (value) => {
    try {
      const u = new URL(value);
      return (
        ["http:", "https:"].includes(u.protocol) && !u.username && !u.password
      );
    } catch {
      return false;
    }
  };
  const progressive = (url) =>
    http(url) && !/\.(m3u8|mpd|m4s|ts)(\?|$)/i.test(url);
  const request = async (message) => {
    const result = await api.runtime.sendMessage(message);
    if (!result?.ok)
      throw new Error(result?.error || "Rava connection unavailable");
    return result;
  };
  function attach(video) {
    if (entries.has(video) || entries.size >= 32) return;
    const host = document.createElement("div");
    host.setAttribute("data-rava-video", "");
    host.style.cssText =
      "all:initial;position:fixed;z-index:2147483647;display:none;pointer-events:none;";
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `:host{color-scheme:light}*{box-sizing:border-box}button,select{font:12px/1.5 system-ui,sans-serif}button{border:1px solid #ffffff50;border-radius:8px;background:#12654f;color:white;padding:6px 10px;cursor:pointer;box-shadow:0 2px 12px #0003}button:focus-visible,select:focus-visible{outline:2px solid #63d5ac;outline-offset:2px}button:disabled{opacity:.7}.wrap{pointer-events:auto;position:relative;text-align:right}.panel{margin-top:5px;width:250px;background:#172d26;color:#fff;border:1px solid #658b7b;border-radius:9px;padding:12px;text-align:start;font:12px/1.6 system-ui,sans-serif;box-shadow:0 6px 24px #0005}select{width:100%;margin:7px 0;padding:5px;background:#fff;color:#172d26;border-radius:4px}p{margin:5px 0;overflow-wrap:anywhere}.panel[hidden]{display:none}`;
    style.textContent +=
      ".wrap{width:142px}.panel{position:absolute;right:0;top:100%;max-width:calc(100vw - 24px)}";
    const wrap = document.createElement("div");
    wrap.className = "wrap";
    const button = document.createElement("button");
    button.textContent = "↓ Download · Rava";
    button.type = "button";
    button.setAttribute("aria-expanded", "false");
    const panel = document.createElement("div");
    panel.className = "panel";
    panel.hidden = true;
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Detected video source");
    const send = document.createElement("button");
    send.type = "button";
    send.textContent = "Send to Rava";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    panel.append(select, send, status);
    wrap.append(button, panel);
    shadow.append(style, wrap);
    document.documentElement.append(host);
    const entry = { host, video, panel, button, select, send, status };
    entries.set(video, entry);
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      panel.hidden = !panel.hidden;
      button.setAttribute("aria-expanded", String(!panel.hidden));
      if (panel.hidden) return;
      send.disabled = true;
      status.textContent = "Finding direct video sources…";
      select.replaceChildren();
      try {
        const result = await request({ type: "media-sources" });
        if (result.disabled) {
          panel.hidden = true;
          return;
        }
        if (video.mediaKeys) {
          status.textContent = "Protected video cannot be downloaded by Rava.";
          return;
        }
        const direct = [
          video.currentSrc,
          video.src,
          ...[...video.querySelectorAll("source[src]")].map((s) => s.src),
        ];
        // Frame-level network candidates are offered only for a single player.
        const urls = [
          ...new Set(
            [...direct, ...(entries.size === 1 ? result.sources : [])].filter(
              progressive,
            ),
          ),
        ].slice(0, 24);
        for (const [index, url] of urls.entries()) {
          const option = document.createElement("option");
          option.value = url;
          const active = url === video.currentSrc;
          option.textContent = `${active && video.videoHeight ? `${video.videoHeight}p · ` : ""}${active ? "Current source" : `Detected source ${index + 1}`} · ${new URL(url).hostname}`;
          option.title = url;
          select.append(option);
        }
        send.disabled = !urls.length;
        status.textContent = urls.length
          ? "Direct file sources only. A site may require authentication."
          : "No direct file found. Blob streams, HLS/DASH and protected video are not supported in this version.";
      } catch (error) {
        status.textContent = String(error.message || error);
      }
    });
    send.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      send.disabled = true;
      try {
        if (video.mediaKeys)
          throw new Error("Protected video is not supported.");
        const result = await request({ type: "video-add", url: select.value });
        status.textContent = `Review and confirm this download in Rava: ${result.filename}`;
      } catch (error) {
        status.textContent = String(error.message || error);
      } finally {
        send.disabled = !select.options.length;
      }
    });
    const update = () => schedule();
    entry.update = update;
    for (const event of ["play", "loadedmetadata", "emptied", "resize"])
      video.addEventListener(event, update);
    resize.observe(video);
    visible.observe(video);
  }
  function layout() {
    scheduled = 0;
    if (stopped) return;
    for (const video of document.querySelectorAll("video")) attach(video);
    for (const [video, entry] of entries) {
      if (!video.isConnected) {
        remove(video, entry);
        continue;
      }
      const rect = video.getBoundingClientRect();
      const full = document.fullscreenElement;
      const show =
        rect.width >= 180 &&
        rect.height >= 100 &&
        rect.bottom > 0 &&
        rect.top < innerHeight &&
        (!full || full.contains(video)) &&
        !video.mediaKeys;
      entry.host.style.display = show ? "block" : "none";
      const parent = full && full !== video ? full : document.documentElement;
      if (entry.host.parentNode !== parent) parent.append(entry.host);
      entry.host.style.top = `${Math.max(4, rect.top + 10)}px`;
      entry.host.style.left = `${Math.max(4, Math.min(innerWidth - 150, rect.right - 152))}px`;
    }
  }
  function remove(video, entry) {
    resize.unobserve(video);
    visible.unobserve(video);
    entry.host.remove();
    entries.delete(video);
    for (const event of ["play", "loadedmetadata", "emptied", "resize"])
      video.removeEventListener(event, entry.update);
  }
  function schedule() {
    if (!scheduled && !stopped) scheduled = requestAnimationFrame(layout);
  }
  const resize = new ResizeObserver(schedule);
  const visible = new IntersectionObserver(schedule);
  const mutations = new MutationObserver((records) => {
    if (
      records.some((r) =>
        [...r.addedNodes, ...r.removedNodes].some(
          (n) =>
            n.nodeType === 1 &&
            (n.matches?.("video") || n.querySelector?.("video")),
        ),
      )
    )
      schedule();
  });
  async function start() {
    try {
      if ((await request({ type: "media-sources" })).disabled) return;
    } catch {
      return;
    }
    mutations.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    addEventListener("scroll", schedule, true);
    addEventListener("resize", schedule);
    document.addEventListener("fullscreenchange", schedule);
    schedule();
  }
  addEventListener("pagehide", () => {
    stopped = true;
    cancelAnimationFrame(scheduled);
    mutations.disconnect();
    resize.disconnect();
    visible.disconnect();
    removeEventListener("scroll", schedule, true);
    removeEventListener("resize", schedule);
    document.removeEventListener("fullscreenchange", schedule);
    for (const [video, entry] of entries) remove(video, entry);
  });
  addEventListener("pageshow", (event) => {
    if (event.persisted) {
      stopped = false;
      scheduled = 0;
      void start();
    }
  });
  void start();
})();
