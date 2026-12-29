// Pure policy shared by the worker and tests. No browser history is collected.
export function excluded(url, sites = []) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return sites.some((site) => host === site || host.endsWith(`.${site}`));
  } catch {
    return true;
  }
}

export function parseSites(text) {
  const sites = [
    ...new Set(
      text
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((value) => {
          const host = new URL(`https://${value.toLowerCase()}`).hostname;
          if (
            value.includes("/") ||
            value.includes(":") ||
            !host ||
            host !== value.toLowerCase()
          )
            throw new Error("Enter hostnames only, for example example.com");
          return host;
        }),
    ),
  ];
  if (sites.length > 100) throw new Error("At most 100 excluded sites.");
  return sites;
}

export function mediaCandidate(details) {
  try {
    const url = new URL(details.url);
    const type =
      details.responseHeaders?.find(
        (h) => h.name.toLowerCase() === "content-type",
      )?.value || "";
    return (
      details.statusCode === 200 &&
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      /^video\/(mp4|webm|ogg|quicktime)(;|$)/i.test(type) &&
      !/\.(m3u8|mpd|m4s|ts)$/i.test(url.pathname) &&
      ![...url.searchParams.keys()].some((key) =>
        /^(range|sq|segment|part)$/i.test(key),
      )
    );
  } catch {
    return false;
  }
}

// Pausing can lose the race to a tiny completed download. Never hand off unless
// search confirms it is still paused and incomplete. Never cancel before ACK.
export async function captureDownload(api, item, accept) {
  let paused = false;
  let accepted = false;
  try {
    await api.pause(item.id);
    paused = true;
    const [current] = await api.search({ id: item.id });
    if (!current || current.state !== "in_progress" || !current.paused) return;
    await accept(current);
    accepted = true;
    try {
      await api.cancel(item.id);
    } catch {
      throw new Error(
        "Rava accepted the file, but Chrome could not cancel its paused transfer. Cancel that browser item manually.",
      );
    }
  } finally {
    if (paused && !accepted) {
      const [current] = await api.search({ id: item.id });
      if (current?.state === "in_progress" && current.paused)
        await api.resume(item.id);
    }
  }
}
