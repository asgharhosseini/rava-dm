import { parseUrls } from "./utils";

export type LinkSeparator =
  "newline" | "whitespace" | "comma" | "semicolon" | "custom" | "text";
export type TextImport = {
  urls: string[];
  invalid: string[];
  duplicates: number;
};

export function parseDownloadText(
  input: string,
  separator: LinkSeparator,
  custom = "",
): TextImport {
  if (
    input.length > 1024 * 1024 ||
    new TextEncoder().encode(input).length > 1024 * 1024
  )
    throw new Error("importTooLarge");
  if (
    separator === "custom" &&
    (!custom.length || custom.length > 32 || /[\r\n]/.test(custom))
  ) {
    throw new Error("customSeparatorHint");
  }
  let chunks: string[];
  switch (separator) {
    case "newline":
      chunks = input.split(/\r?\n/);
      break;
    case "whitespace":
      chunks = input.split(/\s+/u);
      break;
    case "comma":
      chunks = input.split(/[,،\r\n]+/u);
      break;
    case "semicolon":
      chunks = input.split(/[;؛\r\n]+/u);
      break;
    case "custom":
      chunks = input.split(/\r?\n/).flatMap((line) => line.split(custom));
      break;
    // Only explicit URL tokens are extracted. Opaque query bytes and punctuation
    // are never decoded, stripped or rewritten; the preview shows exact results.
    case "text":
      chunks = input.match(/\b[a-z][a-z\d+.-]*:\/\/[^\s<>"']+/gi) || [];
      break;
  }
  const values = chunks.map((value) => value.trim()).filter(Boolean);
  if (values.length > 1000) throw new Error("tooManyUrls");
  const result: TextImport = { urls: [], invalid: [], duplicates: 0 };
  const seen = new Set<string>();
  for (const value of values) {
    try {
      if (
        value.length > 16384 ||
        new TextEncoder().encode(value).length > 16384 ||
        /\s/u.test(value)
      )
        throw new Error("invalidUrl");
      parseUrls(value);
      if (seen.has(value)) {
        result.duplicates++;
        continue;
      }
      seen.add(value);
      result.urls.push(value);
    } catch {
      result.invalid.push(value);
    }
  }
  if (result.urls.length > 100) throw new Error("tooManyUrls");
  return result;
}
