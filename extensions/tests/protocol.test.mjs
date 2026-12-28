import { test } from "node:test";
import assert from "node:assert/strict";
import { validUrl, normalizeLinks } from "../shared/protocol.js";

test("only explicit HTTP(S) links without embedded credentials are accepted", () => {
  assert.equal(validUrl("https://example.com/file.zip"), true);
  for (const value of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "ftp://example.com/a",
    "https://user:password@example.com",
    null,
    {},
    "not a URL",
  ])
    assert.equal(validUrl(value), false);
});
test("page discovery deduplicates, validates, and caps a batch at 100", () => {
  assert.deepEqual(
    normalizeLinks([
      "https://example.com/a",
      "https://example.com/a",
      "data:abc",
      "https://example.com/b",
    ]),
    ["https://example.com/a", "https://example.com/b"],
  );
  assert.equal(
    normalizeLinks(
      Array.from({ length: 200 }, (_, i) => `https://example.com/${i}`),
    ).length,
    100,
  );
  assert.deepEqual(normalizeLinks(null), []);
});
