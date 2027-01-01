import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { endianness } from "node:os";

const suffix = process.platform === "win32" ? ".exe" : "";
const bin = path.resolve(process.env.RAVA_BIN_DIR || "target/debug");
const origin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/";
await mkdir("test-results", { recursive: true });
const root = await mkdtemp(path.resolve("test-results/native-"));
await writeFile(
  path.join(root, "native-host.json"),
  JSON.stringify({ allowed_origins: [origin] }),
);
const env = { ...process.env, RAVA_DATA_DIR: root };
const pack = (value) => {
  const data = Buffer.from(JSON.stringify(value));
  const size = Buffer.alloc(4);
  if (endianness() === "LE") size.writeUInt32LE(data.length);
  else size.writeUInt32BE(data.length);
  return Buffer.concat([size, data]);
};
async function send(messages, caller = origin) {
  const child = spawn(path.join(bin, `rava-native${suffix}`), [caller], {
    env,
    windowsHide: true,
  });
  const output = [],
    errors = [];
  child.stdout.on("data", (data) => output.push(data));
  child.stderr.on("data", (data) => errors.push(data));
  const completion = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code));
  });
  child.stdin.end(Buffer.concat(messages.map(pack)));
  const code = await completion;
  const bytes = Buffer.concat(output),
    responses = [];
  let offset = 0;
  while (offset + 4 <= bytes.length) {
    const length =
      endianness() === "LE"
        ? bytes.readUInt32LE(offset)
        : bytes.readUInt32BE(offset);
    responses.push(
      JSON.parse(bytes.subarray(offset + 4, offset + 4 + length).toString()),
    );
    offset += 4 + length;
  }
  return { code, responses, stderr: Buffer.concat(errors).toString() };
}

test("native protocol persists review requests without starting a download", async () => {
  const { code, responses } = await send([
    { type: "ping" },
    { type: "prepare", url: "https://example.com/fixture.zip", capture: true },
  ]);
  assert.equal(code, 0);
  assert.equal(responses[0].ok, true);
  assert.equal(responses[1].state, "awaiting");
  assert.ok(responses[0].capabilities.includes("download-preview-v1"));
  const transitions = await send([
    { type: "status", id: responses[1].id },
    { type: "commit", id: responses[1].id },
    { type: "abort", id: responses[1].id },
  ]);
  assert.equal(transitions.responses[0].state, "awaiting");
  assert.equal(transitions.responses[1].ok, false);
  assert.equal(transitions.responses[2].state, "declined");
  const jobs = JSON.parse(
    execFileSync(path.join(bin, `rava-cli${suffix}`), ["list"], {
      env,
      encoding: "utf8",
      windowsHide: true,
    }),
  );
  assert.equal(jobs.length, 0);
});
test("duplicate URLs, unknown fields, unknown commands and unsafe schemes fail closed", async () => {
  await send([{ type: "prepare", url: "https://example.com/duplicate.zip" }]);
  const { responses } = await send([
    { type: "prepare", url: "https://example.com/duplicate.zip" },
    { type: "prepare", url: "file:///C:/Windows/win.ini" },
    {
      type: "prepare",
      url: "https://example.com/new.zip",
      directory: "C:/Windows",
    },
    { type: "execute", command: "anything" },
    { type: "add", url: "https://example.com/legacy.zip" },
  ]);
  assert.equal(responses.length, 5);
  assert.match(responses[4].error, /Update Rava Connect/);
  assert.ok(responses.every((response) => response.ok === false));
});

test("native JSON framing and storage preserve opaque URL bytes and browser context", async () => {
  const request = {
    type: "prepare",
    url: "https://example.test/owned.bin?opaque=a%2Fb%20C&x=a+b&x=a%20b&empty=&",
    filename: "owned.bin",
    referer: "https://page.example.test/watch?v=fixture",
    user_agent: "Rava-Owned-Native-Fixture/1.0",
    page_title: "عنوان صفحهٔ آزمایشی",
    media_title: "Owned video fixture",
    filename_is_suggestion: true,
  };
  const result = await send([request]);
  assert.equal(result.responses[0].ok, true);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(root, "rava.db"), { readOnly: true });
  try {
    const row = db
      .prepare("SELECT payload FROM intake WHERE id=?")
      .get(result.responses[0].id);
    const item = JSON.parse(row.payload);
    assert.equal(item.request.url, request.url);
    assert.equal(item.request.referer, request.referer);
    assert.equal(item.request.user_agent, request.user_agent);
    assert.equal(item.request.page_title, request.page_title);
    assert.equal(item.request.media_title, request.media_title);
    assert.equal(item.request.filename_is_suggestion, true);
    assert.equal(item.state, "awaiting");
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM downloads").get().count,
      0,
    );
  } finally {
    db.close();
  }
  await send([{ type: "abort", id: result.responses[0].id }]);
});
test("unregistered extension origin is rejected before receiving messages", async () => {
  const result = await send(
    [{ type: "ping" }],
    "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/",
  );
  assert.notEqual(result.code, 0);
  assert.equal(result.responses.length, 0);
  assert.match(result.stderr, /not allowed/);
});
