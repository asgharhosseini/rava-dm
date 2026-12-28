import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, createPublicKey } from "node:crypto";

test("Chrome identity is a valid public key with the expected stable extension ID", async () => {
  const identity = JSON.parse(
    await readFile(new URL("../identity.json", import.meta.url), "utf8"),
  );
  const bytes = Buffer.from(identity.chromium.key, "base64");
  const key = createPublicKey({ key: bytes, format: "der", type: "spki" });
  assert.equal(key.type, "public");
  const actual = createHash("sha256")
    .update(bytes)
    .digest("hex")
    .slice(0, 32)
    .replace(/[0-9a-f]/g, (c) =>
      String.fromCharCode(97 + Number.parseInt(c, 16)),
    );
  assert.equal(actual, identity.chromium.id);
  assert.match(actual, /^[a-p]{32}$/);
  assert.equal("privateKey" in identity.chromium, false);
});
