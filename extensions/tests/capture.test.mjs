import { test } from "node:test";
import assert from "node:assert/strict";
import {
  captureDownload,
  excluded,
  parseSites,
  mediaCandidate,
  awaitReview,
} from "../shared/capture.js";

test("a concurrent activation wins over rollback without resuming a duplicate browser transfer", async () => {
  for (const direct of [true, false]) {
    const events = [];
    const native = async (m) => {
      events.push(m.type);
      if (m.type === "status" && !direct) throw Error("interrupted response");
      return { state: "activated" };
    };
    await captureDownload(
      {
        pause: async () => {},
        search: async () => [{ state: "in_progress", paused: true }],
        cancel: async () => events.push("browser-cancel"),
        resume: async () => events.push("resume"),
      },
      { id: 1 },
      () =>
        awaitReview(
          native,
          { id: "ticket", expires_at: 100 },
          async () => {},
          () => 0,
        ),
    );
    assert(events.includes("browser-cancel"));
    assert(!events.includes("resume"));
    assert(!events.includes("activate"));
  }
});

test("capture waits for UI approval and cancels Chrome before activation", async () => {
  const events = [];
  const native = async (message) => {
    events.push(message.type);
    return { state: message.type === "status" ? "ready" : "committed" };
  };
  const api = {
    pause: async () => events.push("pause"),
    search: async () => [{ state: "in_progress", paused: true }],
    cancel: async () => events.push("browser-cancel"),
    resume: async () => events.push("resume"),
  };
  await captureDownload(api, { id: 1 }, () =>
    awaitReview(
      native,
      { id: "ticket", expires_at: 100 },
      async () => {},
      () => 0,
    ),
  );
  assert.deepEqual(events, [
    "pause",
    "status",
    "commit",
    "browser-cancel",
    "activate",
  ]);
});

test("cancelled or expired review aborts intake and resumes the browser", async () => {
  for (const declined of [true, false]) {
    let time = 0;
    const events = [];
    const native = async (message) => {
      events.push(message.type);
      return { state: declined ? "declined" : "awaiting" };
    };
    const api = {
      pause: async () => {},
      search: async () => [{ state: "in_progress", paused: true }],
      cancel: async () => events.push("browser-cancel"),
      resume: async () => events.push("resume"),
    };
    await assert.rejects(
      captureDownload(api, { id: 1 }, () =>
        awaitReview(
          native,
          { id: "ticket", expires_at: 1 },
          async (ms) => {
            time += ms;
          },
          () => time,
        ),
      ),
    );
    assert(events.includes("abort"));
    assert.equal(events.at(-1), "resume");
    assert(!events.includes("browser-cancel"));
    assert(!events.includes("activate"));
  }
});

test("Chrome cancellation failure rolls back the saved handoff before resuming", async () => {
  const events = [];
  const native = async (m) => {
    events.push(m.type);
    return { state: m.type === "status" ? "ready" : "declined" };
  };
  await assert.rejects(
    captureDownload(
      {
        pause: async () => {},
        search: async () => [{ state: "in_progress", paused: true }],
        cancel: async () => {
          throw Error("failure");
        },
        resume: async () => events.push("resume"),
      },
      { id: 1 },
      () =>
        awaitReview(
          native,
          { id: "ticket", expires_at: 100 },
          async () => {},
          () => 0,
        ),
    ),
  );
  assert.deepEqual(events, ["status", "commit", "abort", "resume"]);
});

test("activation failure retains confirmed link for recovery without resuming a cancelled browser item", async () => {
  const events = [];
  const native = async (m) => {
    events.push(m.type);
    if (m.type === "activate") throw Error("host offline");
    return { state: "ready" };
  };
  await assert.rejects(
    captureDownload(
      {
        pause: async () => {},
        search: async () => [{ state: "in_progress", paused: true }],
        cancel: async () => events.push("browser-cancel"),
        resume: async () => events.push("resume"),
      },
      { id: 1 },
      () =>
        awaitReview(
          native,
          { id: "ticket", expires_at: 100 },
          async () => {},
          () => 0,
        ),
    ),
    /saved in Rava/,
  );
  assert(!events.includes("resume"));
  assert.equal(events.filter((x) => x === "activate").length, 3);
});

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
