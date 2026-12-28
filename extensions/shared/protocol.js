export const HOST = "io.github.asgharhosseini.rava";
export const MAX_LINKS = 100;

export function validUrl(value) {
  if (typeof value !== "string" || value.length > 16384) return false;
  try {
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !!url.hostname &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function normalizeLinks(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter(validUrl))].slice(0, MAX_LINKS);
}
