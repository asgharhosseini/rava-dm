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

test("native protocol frames multiple messages and durably queues before ACK", async () => {
  const { code, responses } = await send([
    { type: "ping" },
    { type: "add", url: "https://example.com/fixture.zip" },
  ]);
  assert.equal(code, 0);
  assert.equal(responses[0].ok, true);
  assert.equal(responses[1].state, "queued");
  const jobs = JSON.parse(
    execFileSync(path.join(bin, `rava-cli${suffix}`), ["list"], {
      env,
      encoding: "utf8",
      windowsHide: true,
    }),
  );
  assert.ok(jobs.some((job) => job.id === responses[1].id));
});
test("duplicate URLs, unknown fields, unknown commands and unsafe schemes fail closed", async () => {
  const { responses } = await send([
    { type: "add", url: "https://example.com/fixture.zip" },
    { type: "add", url: "file:///C:/Windows/win.ini" },
    {
      type: "add",
      url: "https://example.com/new.zip",
      directory: "C:/Windows",
    },
    { type: "execute", command: "anything" },
  ]);
  assert.equal(responses.length, 4);
  assert.ok(responses.every((response) => response.ok === false));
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
