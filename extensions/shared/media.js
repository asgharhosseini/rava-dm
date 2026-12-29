// Classify observed responses, never extract/decode site signatures or fetch
// page configuration. Range HTTP responses can still identify a complete file.
export function mediaSource(details) {
  try {
    const url = new URL(details.url);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      details.url.length > 8192 ||
      ![200, 206].includes(details.statusCode) ||
      (details.method && details.method !== "GET")
    )
      return null;
    const header = (name) =>
      details.responseHeaders?.find((h) => h.name.toLowerCase() === name)
        ?.value || "";
    const mime = header("content-type").split(";")[0].trim().toLowerCase();
    const path = url.pathname.toLowerCase();
    let kind;
    if (/mpegurl/.test(mime) || path.endsWith(".m3u8")) kind = "hls";
    else if (mime === "application/dash+xml" || path.endsWith(".mpd"))
      kind = "dash";
    else {
      if (
        /\.(m4s|ts|aac)$/.test(path) ||
        /\/(segment|fragment|chunk|seg)[-_]?\d+\./.test(path) ||
        [...url.searchParams.keys()].some((k) =>
          /^(sq|segment|part|bytestart|byteend)$/i.test(k),
        )
      )
        return null;
      const declared = (url.searchParams.get("mime") || mime).toLowerCase();
      if (/^video\/(mp4|webm|ogg|quicktime)$/.test(declared)) kind = "video";
      else if (/^audio\/(mp4|webm|ogg|mpeg)$/.test(declared)) kind = "audio";
      else return null;
      const range = url.searchParams.get("range");
      if (range) {
        // Only Google's observed complete videoplayback endpoint has a known
        // whole-resource range parameter. Preserve every other signed byte.
        if (
          !(
            url.hostname === "googlevideo.com" ||
            url.hostname.endsWith(".googlevideo.com")
          ) ||
          !/^\d+-\d*$/.test(range) ||
          !/^\d+$/.test(url.searchParams.get("clen") || "")
        )
          return null;
      }
    }
    const normalized =
      kind === "video" || kind === "audio"
        ? details.url
            .replace(/([?&])range=[^&#]*(&?)/, (_m, before, after) =>
              after ? before : before === "?" ? "?" : "",
            )
            .replace(/\?$/, "")
        : details.url;
    return {
      url: normalized,
      kind,
      mime,
      group: url.hostname.endsWith(".googlevideo.com")
        ? url.searchParams.get("id") || ""
        : "",
      observed_at: Date.now(),
      documentId: details.documentId || "",
    };
  } catch {
    return null;
  }
}

export function availableSources(records, documentId = "", time = Date.now()) {
  return records.filter(
    (s) =>
      time - s.observed_at < 20 * 60 * 1000 &&
      (!documentId || !s.documentId || s.documentId === documentId),
  );
}

export function mediaHint(hint, documentId = "", time = Date.now()) {
  if (
    !hint ||
    typeof hint.url !== "string" ||
    !Number.isFinite(hint.observed_at) ||
    hint.observed_at > time + 30000 ||
    time - hint.observed_at > 20 * 60 * 1000
  )
    return null;
  try {
    const url = new URL(hint.url);
    const google =
      url.hostname === "googlevideo.com" ||
      url.hostname.endsWith(".googlevideo.com");
    const mime = google ? url.searchParams.get("mime") || "" : "";
    const ext = url.pathname.toLowerCase();
    const type =
      mime ||
      (ext.endsWith(".m3u8")
        ? "application/vnd.apple.mpegurl"
        : ext.endsWith(".mpd")
          ? "application/dash+xml"
          : ext.endsWith(".webm")
            ? "video/webm"
            : ext.endsWith(".mp4")
              ? "video/mp4"
              : ext.endsWith(".m4a")
                ? "audio/mp4"
                : "");
    const source = mediaSource({
      url: hint.url,
      statusCode: 200,
      method: "GET",
      documentId,
      responseHeaders: [{ name: "Content-Type", value: type }],
    });
    return source ? { ...source, observed_at: hint.observed_at } : null;
  } catch {
    return null;
  }
}
