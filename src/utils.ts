import type { Download } from "./types";

export function bytes(value: number | null): string {
  if (value === null) return "—";
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let i = 0;
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024;
    i++;
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[i]}`;
}
export function percent(job: Download): number {
  if (job.status === "completed") return 100;
  return job.total
    ? Math.min(100, Math.max(0, (job.downloaded / job.total) * 100))
    : 0;
}
export function remaining(job: Download): string {
  if (!job.total || !job.speed) return "—";
  const seconds = Math.max(
    0,
    Math.ceil((job.total - job.downloaded) / job.speed),
  );
  return seconds < 60
    ? `${seconds}s`
    : seconds < 3600
      ? `${Math.ceil(seconds / 60)}m`
      : `${Math.floor(seconds / 3600)}h ${Math.ceil((seconds % 3600) / 60)}m`;
}
export function hostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "—";
  }
}
export function parseUrls(input: string): string[] {
  const values = [
    ...new Set(
      input
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (!values.length) throw new Error("emptyUrls");
  if (values.length > 100) throw new Error("tooManyUrls");
  for (const value of values) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error("invalidUrl");
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password
    )
      throw new Error("invalidUrl");
  }
  return values;
}
