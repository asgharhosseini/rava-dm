import { describe, expect, it } from "vitest";
import { parseDownloadText } from "./text-import";

describe("text download import", () => {
  it("uses only the chosen separators and preserves opaque URL bytes", () => {
    const raw =
      "https://example.com/a?x=one,two;three&token=a%2Bb&empty=&x=2#part";
    expect(parseDownloadText(raw, "newline").urls).toEqual([raw]);
    expect(
      parseDownloadText(
        `\uFEFF${raw}\r\n${raw}\r\nhttps://example.com/b`,
        "newline",
      ),
    ).toEqual({
      urls: [raw, "https://example.com/b"],
      duplicates: 1,
      invalid: [],
    });
    expect(
      parseDownloadText(
        "https://example.com/a https://example.com/b\thttps://example.com/c",
        "whitespace",
      ).urls,
    ).toHaveLength(3);
    expect(
      parseDownloadText(
        "https://example.com/a,https://example.com/b،https://example.com/c",
        "comma",
      ).urls,
    ).toHaveLength(3);
    expect(
      parseDownloadText(
        "https://example.com/a;https://example.com/b؛https://example.com/c",
        "semicolon",
      ).urls,
    ).toHaveLength(3);
    expect(
      parseDownloadText(
        "https://example.com/a.*https://example.com/b\nhttps://example.com/c",
        "custom",
        ".*",
      ).urls,
    ).toHaveLength(3);
  });
  it("extracts explicit tokens from prose without rewriting URL punctuation", () => {
    expect(
      parseDownloadText(
        'First <https://example.com/a?x=1,2&sig=%2B> then "https://example.com/b" and https://example.com/a?x=1,2&sig=%2B',
        "text",
      ),
    ).toEqual({
      urls: ["https://example.com/a?x=1,2&sig=%2B", "https://example.com/b"],
      duplicates: 1,
      invalid: [],
    });
    expect(parseDownloadText("https://example.com/a).", "text").urls).toEqual([
      "https://example.com/a).",
    ]);
  });
  it("separates invalid and credential-bearing entries without submitting them", () => {
    expect(
      parseDownloadText(
        "https://example.com/good\nfile:///C:/bad\nhttps://alice:secret@example.com/a\nnot a URL\nhttps://example.com/a https://example.com/b",
        "newline",
      ),
    ).toEqual({
      urls: ["https://example.com/good"],
      duplicates: 0,
      invalid: [
        "file:///C:/bad",
        "https://alice:secret@example.com/a",
        "not a URL",
        "https://example.com/a https://example.com/b",
      ],
    });
    expect(parseDownloadText("hello world", "text").urls).toEqual([]);
  });
  it("bounds text, separator and batch sizes without silently truncating", () => {
    expect(() =>
      parseDownloadText("x".repeat(1024 * 1024 + 1), "text"),
    ).toThrow("importTooLarge");
    expect(() => parseDownloadText("ا".repeat(600000), "text")).toThrow(
      "importTooLarge",
    );
    expect(() =>
      parseDownloadText("https://example.com/a", "custom", ""),
    ).toThrow("customSeparatorHint");
    expect(() =>
      parseDownloadText("https://example.com/a", "custom", "\n"),
    ).toThrow("customSeparatorHint");
    expect(() =>
      parseDownloadText("https://example.com/a", "custom", "x".repeat(33)),
    ).toThrow("customSeparatorHint");
    expect(() =>
      parseDownloadText(
        Array.from({ length: 101 }, (_, i) => `https://example.com/${i}`).join(
          "\n",
        ),
        "newline",
      ),
    ).toThrow("tooManyUrls");
    expect(() => parseDownloadText("bad\n".repeat(1001), "newline")).toThrow(
      "tooManyUrls",
    );
    expect(
      parseDownloadText("https://example.com/" + "a".repeat(16384), "newline")
        .invalid,
    ).toHaveLength(1);
  });
});
