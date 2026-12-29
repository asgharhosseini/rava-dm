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
    await api.cancel(item.id);
  } finally {
    if (paused && !accepted) {
      const [current] = await api.search({ id: item.id });
      if (current?.state === "in_progress" && current.paused)
        await api.resume(item.id);
    }
  }
}
