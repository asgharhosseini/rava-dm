import { describe, expect, it } from "vitest";
import { bytes, parseUrls, percent } from "./utils";
import type { Download } from "./types";

describe("download inputs and progress", () => {
  it("deduplicates line input and refuses credential URLs and unsafe schemes", () => {
    expect(
      parseUrls(
        " https://example.com/a\r\nhttps://example.com/a\nhttps://example.com/b ",
      ),
    ).toEqual(["https://example.com/a", "https://example.com/b"]);
    expect(() => parseUrls("file:///C:/test")).toThrow("invalidUrl");
    expect(() => parseUrls("https://alice:secret@example.com")).toThrow(
      "invalidUrl",
    );
    expect(() => parseUrls("")).toThrow("emptyUrls");
  });
  it("bounds large batches", () => {
    expect(() =>
      parseUrls(
        Array.from({ length: 101 }, (_, i) => `https://example.com/${i}`).join(
          "\n",
        ),
      ),
    ).toThrow("tooManyUrls");
  });
  it("does not report unknown sizes as zero or divide by zero", () => {
    expect(bytes(null)).toBe("—");
    expect(bytes(1024)).toBe("1.0 KB");
    expect(
      percent({
        total: null,
        downloaded: 1024,
        status: "downloading",
      } as Download),
    ).toBe(0);
    expect(
      percent({ total: 0, downloaded: 0, status: "completed" } as Download),
    ).toBe(100);
  });
});
