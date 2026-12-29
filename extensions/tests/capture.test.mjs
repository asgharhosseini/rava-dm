import { test } from "node:test";
import assert from "node:assert/strict";
import {
  captureDownload,
  excluded,
  parseSites,
  mediaCandidate,
} from "../shared/capture.js";

test("capture cancels only after a paused file has durable acceptance", async () => {
  const events = [];
  const api = {
    pause: async () => events.push("pause"),
    search: async () => [{ paused: true, state: "in_progress" }],
    cancel: async () => events.push("cancel"),
    resume: async () => events.push("resume"),
  };
  await captureDownload(api, { id: 1 }, async () => events.push("ack"));
  assert.deepEqual(events, ["pause", "ack", "cancel"]);
});
test("native failure restores browser download, completed files never hand off", async () => {
  const events = [];
  const api = {
    pause: async () => {},
    search: async () => [{ paused: true, state: "in_progress" }],
    cancel: async () => events.push("cancel"),
    resume: async () => events.push("resume"),
  };
  await assert.rejects(
    captureDownload(api, { id: 1 }, async () => {
      throw Error("host unavailable");
    }),
  );
  assert.deepEqual(events, ["resume"]);
  api.search = async () => [{ state: "complete" }];
  await captureDownload(api, { id: 1 }, async () => events.push("unexpected"));
  assert.deepEqual(events, ["resume"]);
});
test("site exclusions include subdomains but not suffix lookalikes", () => {
  const sites = parseSites("example.com\nexample.com test.org");
  assert.equal(excluded("https://cdn.example.com/file", sites), true);
  assert.equal(excluded("https://example.com.evil.test/file", sites), false);
  assert.throws(() => parseSites("example.com/path"));
});

test("network video candidates exclude partial and adaptive fragments", () => {
  const file = {
    url: "https://example.com/clip.mp4",
    statusCode: 200,
    responseHeaders: [{ name: "Content-Type", value: "video/mp4" }],
  };
  assert.equal(mediaCandidate(file), true);
  assert.equal(mediaCandidate({ ...file, statusCode: 206 }), false);
  assert.equal(
    mediaCandidate({ ...file, url: file.url + "?range=0-1000" }),
    false,
  );
  assert.equal(
    mediaCandidate({ ...file, url: "https://example.com/segment.m4s" }),
    false,
  );
});

test("browser cancellation failure after ACK keeps its transfer paused", async () => {
  let resumed = false;
  await assert.rejects(
    captureDownload(
      {
        pause: async () => {},
        search: async () => [{ paused: true, state: "in_progress" }],
        cancel: async () => {
          throw Error("cancel failed");
        },
        resume: async () => {
          resumed = true;
        },
      },
      { id: 1 },
      async () => {},
    ),
    /Rava accepted/,
  );
  assert.equal(resumed, false);
});
