(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const build = api.runtime.getManifest().version;
  globalThis.__ravaVideoCleanup?.();
  globalThis.__ravaVideoInstalled = build;
  const instance = crypto.randomUUID();
  for (const style of document.querySelectorAll(
    "style[data-rava-session-style]",
  ))
    style.remove();
  const legacyStyle = document.createElement("style");
  legacyStyle.setAttribute("data-rava-session-style", "");
  legacyStyle.textContent = `[data-rava-video]:not([data-rava-instance="${instance}"]){display:none!important}`;
  document.documentElement.append(legacyStyle);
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
  const sourceKind = (url) =>
    /\.m3u8(\?|$)/i.test(url)
      ? "hls"
      : /\.mpd(\?|$)/i.test(url)
        ? "dash"
        : "video";
  const codecName = (value = "") =>
    /avc[13]/i.test(value)
      ? "H.264"
      : /av01/i.test(value)
        ? "AV1"
        : /vp0?9/i.test(value)
          ? "VP9"
          : /hev1|hvc1/i.test(value)
            ? "H.265"
            : value.split(",")[0];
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
    host.setAttribute("data-rava-version", build);
    host.setAttribute("data-rava-instance", instance);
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
    const audio = document.createElement("select");
    audio.setAttribute("aria-label", "Audio track");
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.textContent = "Refresh sources";
    const send = document.createElement("button");
    send.type = "button";
    send.textContent = "Send to Rava";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const qualityLabel = document.createElement("p");
    qualityLabel.textContent = "کیفیت و فرمت / Quality";
    const qualityInfo = document.createElement("p");
    qualityInfo.setAttribute("data-rava-quality-info", "");
    panel.append(
      qualityLabel,
      select,
      qualityInfo,
      audio,
      refresh,
      send,
      status,
    );
    wrap.append(button, panel);
    shadow.append(style, wrap);
    document.documentElement.append(host);
    const entry = { host, video, panel, button, select, audio, send, status };
    entries.set(video, entry);
    let candidates = [];
    let audioCandidates = [];
    let qualities = [];
    const selectionChanged = () => {
      const selected = candidates.find((s) => s.url === select.value);
      send.disabled = !selected;
      const meta = qualities.find(
        (q) => q.url === select.value || `unavailable:${q.id}` === select.value,
      );
      qualityInfo.textContent = meta
        ? [
            meta.label,
            meta.fps ? `${meta.fps} fps` : "",
            meta.mime?.split("/")[1] || "",
            meta.codec,
            meta.has_audio
              ? "همراه صدا / With audio"
              : "صدای جداگانه / Separate audio",
            meta.bytes
              ? `${(meta.bytes / 1048576).toFixed(1)} MiB`
              : "حجم نامشخص / Size unknown",
            meta.bitrate ? `${Math.round(meta.bitrate / 1000)} kb/s` : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "";
      if (!selected && meta)
        status.textContent =
          "این کیفیت را پلیر گزارش کرده، اما لینک قابل دانلود آن در Rava موجود نیست. کیفیت دیگری را انتخاب کنید. / No reusable download URL for this quality.";
      if (selected)
        status.textContent =
          "منبع این کیفیت پیدا شده؛ دریافت آن در برنامه بررسی می‌شود. / Source found; transfer not yet verified.";
      if (selected?.has_audio === false && !audioCandidates.length)
        status.textContent +=
          " منبع صدای جداگانه پیدا نشد؛ این فایل ممکن است فقط تصویر باشد.";
      audio.hidden =
        !selected || selected.kind !== "video" || !audioCandidates.length;
      if (selected?.group) {
        const matching = audioCandidates.find(
          (s) => s.group === selected.group,
        );
        audio.value = selected.has_audio
          ? ""
          : matching?.url ||
            (audioCandidates.length === 1 && entries.size === 1
              ? audioCandidates[0].url
              : "");
      }
    };
    select.addEventListener("change", selectionChanged);
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      panel.hidden = !panel.hidden;
      button.setAttribute("aria-expanded", String(!panel.hidden));
      if (panel.hidden) return;
      await findSources();
    });
    refresh.addEventListener("click", () => void findSources());
    async function findSources() {
      send.disabled = true;
      refresh.disabled = true;
      status.textContent = "Finding video and audio sources…";
      select.replaceChildren();
      audio.replaceChildren();
      try {
        const hints = performance
          .getEntriesByType("resource")
          .filter((e) =>
            /googlevideo\.com\/|\.(mp4|webm|m4a|m3u8|mpd)(\?|$)/i.test(e.name),
          )
          .slice(-64)
          .map((e) => ({
            url: e.name,
            observed_at: performance.timeOrigin + e.startTime,
          }));
        const result = await request({ type: "media-sources", hints });
        qualities = (result.player?.qualities || [])
          .slice()
          .sort(
            (a, b) =>
              b.height - a.height || b.fps - a.fps || b.bitrate - a.bitrate,
          );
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
        const sources = [...(result.sources || [])];
        for (const url of direct.filter(http)) {
          if (
            !/\.(m4s|ts)(\?|$)/i.test(url) &&
            !sources.some((s) => s.url === url)
          )
            sources.unshift({ url, kind: sourceKind(url) });
        }
        candidates = sources
          .filter((s) => s.kind !== "audio")
          .sort(
            (a, b) =>
              Number(["hls", "dash"].includes(b.kind)) -
              Number(["hls", "dash"].includes(a.kind)),
          )
          .slice(0, 64);
        audioCandidates = sources.filter((s) => s.kind === "audio");
        candidates.sort(
          (a, b) =>
            (qualities.find((q) => q.url === b.url)?.height || 0) -
            (qualities.find((q) => q.url === a.url)?.height || 0),
        );
        for (const [index, source] of candidates.entries()) {
          const { url, kind } = source;
          const meta = qualities.find((q) => q.url === url);
          const option = document.createElement("option");
          option.value = url;
          const active = url === video.currentSrc;
          option.textContent = meta
            ? `${meta.label}${meta.fps ? ` · ${meta.fps}fps` : ""} · ${meta.mime.split("/")[1] || "video"}${meta.codec ? ` · ${codecName(meta.codec)}` : ""} · ${meta.has_audio ? "با صدا" : "صدای جدا"} · منبع پیدا شد`
            : `${source.label ? `${source.label} · ` : active && video.videoHeight ? `${video.videoHeight}p · ` : ""}${kind === "hls" ? "HLS playlist" : kind === "dash" ? "DASH playlist" : active ? "Current source" : `Video ${index + 1}`} · ${new URL(url).hostname}`;
          option.title = url;
          select.append(option);
        }
        for (const meta of qualities.filter(
          (q) => !q.url || !candidates.some((s) => s.url === q.url),
        )) {
          const option = document.createElement("option");
          option.value = `unavailable:${meta.id}`;
          option.textContent = `${meta.label}${meta.fps ? ` · ${meta.fps}fps` : ""}${meta.mime ? ` · ${meta.mime.split("/")[1]}` : ""}${meta.codec ? ` · ${codecName(meta.codec)}` : ""} · بدون لینک قابل دانلود`;
          select.append(option);
        }
        const none = document.createElement("option");
        none.value = "";
        none.textContent = "No separate audio (already combined / silent)";
        audio.append(none);
        for (const [index, source] of audioCandidates.entries()) {
          const option = document.createElement("option");
          option.value = source.url;
          option.textContent = `Audio ${index + 1} · ${source.mime || "audio"} · ${new URL(source.url).hostname}`;
          audio.append(option);
        }
        selectionChanged();
        send.disabled = !candidates.length;
        status.textContent = candidates.length
          ? `Choose the video${audioCandidates.length ? " and matching audio track" : ""}. Streaming/merging uses FFmpeg in Rava.${entries.size > 1 ? " Multiple players: check the selected source." : ""}`
          : "Play the video with sound, then refresh sources. No downloadable HTTP source has been observed yet. DRM and browser-only MediaSource data cannot be saved.";
        if (!candidates.length && result.player) {
          const p = result.player;
          status.textContent = p.protected
            ? "The current player reports protected media. Rava cannot save it."
            : p.sabr || p.ciphered
              ? `${p.site}: no clear file URL was exposed (SABR: ${p.sabr ? "yes" : "no"}; signature-wrapped formats: ${p.ciphered}). This playback is not supported; refreshing sources cannot turn it into a direct download.`
              : `${p.site}: no reusable source in player metadata (${p.status}). Network observation also found no supported file. A successful download has not been verified.`;
        }
      } catch (error) {
        status.textContent = String(error.message || error);
      } finally {
        refresh.disabled = false;
      }
    }
    send.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      send.disabled = true;
      try {
        if (video.mediaKeys)
          throw new Error("Protected video is not supported.");
        const selected = candidates.find((s) => s.url === select.value);
        if (!selected) throw Error("Choose a quality with a reusable source.");
        const media = ["hls", "dash"].includes(selected?.kind)
          ? { kind: selected.kind }
          : audio.value
            ? { kind: "split", audio_url: audio.value }
            : undefined;
        const result = await request({
          type: "video-add",
          url: select.value,
          media,
          title: document.title,
          mediaTitle:
            video.getAttribute("title") ||
            video.getAttribute("aria-label") ||
            document.querySelector('meta[property="og:title"]')?.content ||
            document.title,
        });
        status.textContent = `Review and confirm this download in Rava: ${result.filename}`;
      } catch (error) {
        status.textContent = String(error.message || error);
      } finally {
        send.disabled = !candidates.some((s) => s.url === select.value);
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
      if (stopped) return;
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
  const onHide = () => {
    stopped = true;
    cancelAnimationFrame(scheduled);
    mutations.disconnect();
    resize.disconnect();
    visible.disconnect();
    removeEventListener("scroll", schedule, true);
    removeEventListener("resize", schedule);
    document.removeEventListener("fullscreenchange", schedule);
    for (const [video, entry] of entries) remove(video, entry);
  };
  const onShow = (event) => {
    if (event.persisted) {
      stopped = false;
      scheduled = 0;
      void start();
    }
  };
  addEventListener("pagehide", onHide);
  addEventListener("pageshow", onShow);
  globalThis.__ravaVideoCleanup = () => {
    onHide();
    removeEventListener("pagehide", onHide);
    removeEventListener("pageshow", onShow);
    legacyStyle.remove();
  };
  void start();
})();
