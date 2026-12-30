// Serialized into the existing page's MAIN world. Reads only current player
// metadata; no fetch, credentials, signature transforms or script evaluation.
export function readSiteSources() {
  const host = location.hostname;
  const youtube = host === "youtube.com" || host.endsWith(".youtube.com");
  const linkedin = host === "linkedin.com" || host.endsWith(".linkedin.com");
  const result = {
    site: youtube ? "YouTube" : linkedin ? "LinkedIn" : "other",
    sources: [],
    qualities: [],
    ciphered: 0,
    sabr: false,
    protected: false,
    status: "",
  };
  const add = (url, mime = "", label = "", hasAudio = false, group = "") => {
    if (
      typeof url !== "string" ||
      url.length > 8192 ||
      result.sources.length >= 64
    )
      return;
    try {
      const u = new URL(url, location.href);
      if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
        return;
      const type = String(mime).split(";")[0].trim().toLowerCase();
      const needsProbe =
        linkedin &&
        u.hostname === "dms.licdn.com" &&
        u.pathname.startsWith("/playlist/vid/") &&
        !type;
      if (
        !/^video\/|^audio\/|mpegurl|dash\+xml/.test(type) &&
        !/\.(mp4|webm|m4a|m3u8|mpd)(\?|$)/i.test(u.href) &&
        !needsProbe
      )
        return;
      if (!result.sources.some((s) => s.url === u.href))
        result.sources.push({
          url: u.href,
          mime: type,
          label: String(label).slice(0, 80),
          has_audio: hasAudio === true,
          group: String(group).slice(0, 100),
          needs_probe: needsProbe,
        });
    } catch {}
  };
  if (youtube) {
    let player = window.ytInitialPlayerResponse;
    try {
      const current = document.getElementById("movie_player");
      if (typeof current?.getPlayerResponse === "function")
        player = current.getPlayerResponse() || player;
    } catch {}
    const wanted =
      new URL(location.href).searchParams.get("v") ||
      location.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1];
    if (
      wanted &&
      player?.videoDetails?.videoId &&
      wanted !== player.videoDetails.videoId
    ) {
      result.status = "stale-player";
      return result;
    }
    const data = player?.streamingData;
    result.status = String(
      player?.playabilityStatus?.status || "no-player-metadata",
    ).slice(0, 80);
    result.sabr = typeof data?.serverAbrStreamingUrl === "string";
    result.protected = Boolean(
      data?.licenseInfos?.length ||
      player?.playabilityStatus?.drmFamilies?.length,
    );
    const observed =
      typeof performance !== "undefined"
        ? performance.getEntriesByType("resource").slice(-128)
        : [];
    for (const [formats, combined] of [
      [data?.formats, true],
      [data?.adaptiveFormats, false],
    ]) {
      for (const format of Array.isArray(formats) ? formats.slice(0, 64) : []) {
        const videoFormat = String(format?.mimeType || "").startsWith("video/");
        const quality = videoFormat
          ? {
              id: String(format.itag || result.qualities.length),
              label: String(
                format.qualityLabel ||
                  (format.height
                    ? `${format.height}p`
                    : format.quality || "Video"),
              ).slice(0, 40),
              height:
                Number(format.height) ||
                Number(String(format.qualityLabel || "").match(/\d+/)?.[0]) ||
                0,
              fps: Number(format.fps) || 0,
              mime: String(format.mimeType || "").split(";")[0],
              codec:
                String(format.mimeType || "")
                  .match(/codecs="([^"]+)"/)?.[1]
                  ?.slice(0, 60) || "",
              bitrate: Number(format.bitrate) || 0,
              bytes: Number(format.contentLength) || 0,
              has_audio: combined || Boolean(format.audioQuality),
              reason: "no-source",
            }
          : null;
        if (quality) result.qualities.push(quality);
        if (result.protected) {
          if (quality) quality.reason = "protected";
          continue;
        }
        if (format?.signatureCipher || format?.cipher) {
          result.ciphered++;
          if (quality) quality.reason = "unavailable-transport";
          continue;
        }
        let selected = format?.url;
        if (typeof selected === "string") {
          try {
            const original = new URL(selected);
            const match = observed
              .slice()
              .reverse()
              .find((e) => {
                try {
                  const u = new URL(e.name);
                  return (
                    (u.hostname === "googlevideo.com" ||
                      u.hostname.endsWith(".googlevideo.com")) &&
                    u.pathname.endsWith("/videoplayback") &&
                    !u.searchParams.has("range") &&
                    original.searchParams.get("id") &&
                    u.searchParams.get("id") ===
                      original.searchParams.get("id") &&
                    u.searchParams.get("itag") ===
                      String(
                        format.itag || original.searchParams.get("itag"),
                      ) &&
                    (!e.responseStatus || [200, 206].includes(e.responseStatus))
                  );
                } catch {
                  return false;
                }
              });
            if (match) selected = match.name;
          } catch {}
        }
        add(
          selected,
          format?.mimeType,
          format?.qualityLabel || format?.audioQuality || "",
          combined || Boolean(format?.audioQuality),
          player?.videoDetails?.videoId || "",
        );
        if (quality && typeof selected === "string") {
          try {
            const source = result.sources.find(
              (s) => s.url === new URL(selected, location.href).href,
            );
            if (source) {
              quality.url = source.url;
              quality.reason = "";
            }
          } catch {}
        }
      }
    }
    try {
      const current = document.getElementById("movie_player");
      const labels = {
        tiny: "144p",
        small: "240p",
        medium: "360p",
        large: "480p",
        hd720: "720p",
        hd1080: "1080p",
        hd1440: "1440p",
        hd2160: "2160p",
        hd2880: "2880p",
        hd4320: "4320p",
        highres: "High resolution",
      };
      const levels = current?.getAvailableQualityLevels?.();
      for (const level of Array.isArray(levels) ? levels.slice(0, 32) : []) {
        const label = labels[level];
        if (!label) continue;
        const height = Number(label.match(/\d+/)?.[0]) || 0;
        if (
          !result.qualities.some((q) =>
            height ? q.height === height : q.label === label,
          )
        )
          result.qualities.push({
            id: `playback-${level}`,
            label,
            height,
            fps: 0,
            mime: "",
            codec: "",
            bitrate: 0,
            bytes: 0,
            has_audio: false,
            reason: result.protected ? "protected" : "playback-only",
          });
      }
    } catch {}
    if (!result.protected) {
      add(data?.hlsManifestUrl, "application/vnd.apple.mpegurl", "HLS", true);
      add(data?.dashManifestUrl, "application/dash+xml", "DASH", true);
    }
  } else if (linkedin) {
    const metaType =
      document
        .querySelector?.('meta[property="og:video:type"]')
        ?.getAttribute("content") || "";
    for (const selector of [
      'meta[property="og:video"]',
      'meta[property="og:video:url"]',
      'meta[property="og:video:secure_url"]',
      'meta[name="twitter:player:stream"]',
    ]) {
      add(
        document.querySelector?.(selector)?.getAttribute("content"),
        metaType,
        "Page video",
        true,
      );
    }
    let budget = 2 * 1024 * 1024,
      visited = 0;
    const walk = (value, depth = 0, context = "") => {
      if (
        depth > 14 ||
        ++visited > 10000 ||
        !value ||
        typeof value !== "object"
      )
        return;
      if (Array.isArray(value)) {
        for (const child of value.slice(0, 200))
          walk(child, depth + 1, context);
        return;
      }
      const mime = value.mimeType || value.contentType || value.type || context;
      for (const [key, child] of Object.entries(value)) {
        if (
          typeof child === "string" &&
          /^(url|contentUrl|playableUrl|streamingUrl|hlsManifestUrl|dashManifestUrl|masterPlaylistUrl)$/i.test(
            key,
          )
        ) {
          add(
            child,
            typeof mime === "string" ? mime : "",
            value.height ? `${value.height}p` : "",
            false,
          );
        } else if (child && typeof child === "object")
          walk(
            child,
            depth + 1,
            [
              "streamingLocations",
              "streams",
              "progressiveStreams",
              "adaptiveStreams",
            ].includes(key)
              ? mime
              : "",
          );
      }
    };
    for (const node of [
      ...document.querySelectorAll(
        'script[type="application/ld+json"],script[type="application/json"],code[id]',
      ),
    ].slice(0, 32)) {
      const commentText = [...(node.childNodes || [])]
        .filter((n) => n.nodeType === 8)
        .map((n) => n.data || "")
        .join("");
      const text = (node.textContent || commentText || "")
        .trim()
        .replace(/^<!--|-->$/g, "")
        .trim();
      budget -= text.length;
      if (budget < 0) break;
      try {
        walk(JSON.parse(text));
      } catch {}
    }
    result.status = result.sources.length
      ? "metadata-found"
      : "no-player-metadata";
  }
  return result;
}
