import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readSiteSources } from "../shared/site-sources.js";
function read(
  player,
  {
    host = "www.youtube.com",
    href = "https://www.youtube.com/watch?v=fixture",
    code = [],
    observed = [],
    levels = [],
  } = {},
) {
  return vm.runInNewContext(`(${readSiteSources.toString()})()`, {
    URL,
    location: { hostname: host, href, pathname: new URL(href).pathname },
    window: { ytInitialPlayerResponse: player },
    performance: { getEntriesByType: () => observed },
    document: {
      getElementById: () =>
        levels.length ? { getAvailableQualityLevels: () => levels } : null,
      querySelectorAll: () =>
        code.map((entry) =>
          typeof entry === "string" ? { textContent: entry } : entry,
        ),
    },
  });
}
test("reads existing clear YouTube player sources including separate audio, without fetching", () => {
  const r = read({
    videoDetails: { videoId: "fixture" },
    streamingData: {
      formats: [
        {
          url: "https://cdn.example/combined.mp4",
          mimeType: "video/mp4",
          qualityLabel: "360p",
        },
      ],
      adaptiveFormats: [
        {
          url: "https://cdn.example/video",
          mimeType: 'video/webm; codecs="vp9"',
          qualityLabel: "1080p",
        },
        {
          url: "https://cdn.example/audio",
          mimeType: "audio/webm",
          audioQuality: "AUDIO_QUALITY_MEDIUM",
        },
      ],
    },
  });
  assert.equal(r.sources.length, 3);
  assert.equal(r.sources[0].has_audio, true);
  assert.equal(r.sources[1].has_audio, false);
  assert.equal(r.sources[2].group, "fixture");
});
test("reports cipher-only and SABR without parsing or transforming protected fields", () => {
  const r = read({
    streamingData: {
      serverAbrStreamingUrl: "https://example.com/not-requested",
      adaptiveFormats: [
        { signatureCipher: "not-read-or-decoded", mimeType: "video/mp4" },
      ],
    },
  });
  assert.equal(r.sources.length, 0);
  assert.equal(r.ciphered, 1);
  assert.equal(r.sabr, true);
});
test("rejects a stale YouTube SPA player response", () => {
  const r = read({
    videoDetails: { videoId: "previous" },
    streamingData: {
      formats: [
        { url: "https://cdn.example/wrong.mp4", mimeType: "video/mp4" },
      ],
    },
  });
  assert.equal(r.sources.length, 0);
  assert.equal(r.status, "stale-player");
});
test("LinkedIn embedded JSON and JSON-LD yield only recognizable media URLs", () => {
  const r = read(null, {
    host: "www.linkedin.com",
    href: "https://www.linkedin.com/feed/update/fixture",
    code: [
      JSON.stringify({
        data: {
          progressiveStreams: [
            {
              mimeType: "video/mp4",
              height: 720,
              streamingLocations: [{ url: "https://cdn.example/clip.mp4" }],
            },
          ],
          contentUrl: "https://cdn.example/master.m3u8",
          image: { url: "https://cdn.example/avatar.jpg" },
          unsafe: { contentUrl: "file:///private/movie.mp4" },
        },
      }),
    ],
  });
  assert.equal(r.sources.length, 2);
  assert(r.sources.every((s) => s.url.startsWith("https://cdn.example/")));
});

test("LinkedIn comment-wrapped JSON preserves opaque video candidates for HEAD classification", () => {
  const r = read(null, {
    host: "www.linkedin.com",
    href: "https://www.linkedin.com/posts/fixture",
    code: [
      {
        textContent: "",
        childNodes: [
          {
            nodeType: 8,
            data: JSON.stringify({
              contentUrl: "https://dms.licdn.com/playlist/vid/v2/opaque",
            }),
          },
        ],
      },
    ],
  });
  assert.equal(r.sources.length, 1);
  assert.equal(r.sources[0].needs_probe, true);
});
test("uses an exact already-observed browser URL for the same resource/format without transforming signed fields", () => {
  const original =
    "https://r1.googlevideo.com/videoplayback?id=fixture-resource&itag=18&n=metadata-value";
  const observed =
    "https://r1.googlevideo.com/videoplayback?id=fixture-resource&itag=18&n=browser-issued-value";
  const r = read(
    {
      streamingData: {
        formats: [{ url: original, itag: 18, mimeType: "video/mp4" }],
      },
    },
    { observed: [{ name: observed, responseStatus: 200 }] },
  );
  assert.equal(r.sources[0].url, observed);
  const other = read(
    {
      streamingData: {
        formats: [{ url: original, itag: 18, mimeType: "video/mp4" }],
      },
    },
    {
      observed: [
        {
          name: observed.replace("fixture-resource", "another-resource"),
          responseStatus: 200,
        },
      ],
    },
  );
  assert.equal(other.sources[0].url, original);
});

test("partial playback observations do not replace an independent whole-file player URL", () => {
  const original =
    "https://r1.googlevideo.com/videoplayback?id=fixture-resource&itag=18&mime=video%2Fmp4&sig=a%2Fb%20C";
  const r = read(
    {
      streamingData: {
        formats: [{ url: original, itag: 18, mimeType: "video/mp4" }],
      },
    },
    {
      observed: [
        { name: `${original}&range=0-999&clen=9000`, responseStatus: 206 },
      ],
    },
  );
  assert.equal(r.sources[0].url, original);
  assert.equal(r.qualities[0].url, original);
});

test("quality catalog preserves reported resolutions, fps and size while separating reusable URLs from playback-only choices", () => {
  const r = read(
    {
      streamingData: {
        formats: [
          {
            url: "https://cdn.example/360.mp4",
            qualityLabel: "360p",
            mimeType: "video/mp4",
            contentLength: "12345",
          },
        ],
        adaptiveFormats: [
          {
            itag: 137,
            qualityLabel: "1080p60",
            height: 1080,
            fps: 60,
            mimeType: "video/mp4",
            signatureCipher: "not-read",
          },
        ],
      },
    },
    { levels: ["hd2160", "hd1080", "medium", "small"] },
  );
  assert.equal(r.qualities.length, 4);
  const ready = r.qualities.find((q) => q.height === 360);
  assert.equal(ready.bytes, 12345);
  assert(ready.url);
  const full = r.qualities.find((q) => q.height === 1080);
  assert.equal(full.fps, 60);
  assert.equal(full.url, undefined);
  assert.equal(full.reason, "unavailable-transport");
  assert(
    r.qualities.some((q) => q.height === 2160 && q.reason === "playback-only"),
  );
});
