import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaSource, mediaHint, availableSources } from "../shared/media.js";
const response = (url, type, statusCode = 200) => ({
  url,
  statusCode,
  method: "GET",
  responseHeaders: [{ name: "Content-Type", value: type }],
});

test("resource timing restores only recent recognized HTTP media hints", () => {
  const sample = {
    url: "https://r1.googlevideo.com/videoplayback?mime=audio%2Fmp4&id=clip",
    observed_at: 1000,
  };
  assert.equal(mediaHint(sample, "frame", 2000).kind, "audio");
  assert.equal(mediaHint(sample, "frame", 2000).documentId, "frame");
  assert.equal(
    mediaHint({ ...sample, url: "https://cdn.example/video.m3u8" }, "", 2000)
      .kind,
    "hls",
  );
  for (const url of [
    "https://cdn.example/tracker",
    "blob:https://example.com/abc",
    "file:///private/movie.mp4",
  ])
    assert.equal(mediaHint({ ...sample, url }, "", 2000), null);
  assert.equal(mediaHint(sample, "", 2000000), null);
});

test("ordinary byte-range video responses and extensionless files are detected", () => {
  assert.equal(
    mediaSource(response("https://cdn.example/asset", "video/mp4", 206)).kind,
    "video",
  );
  assert.equal(
    mediaSource(response("https://cdn.example/audio", "audio/mp4", 206)).kind,
    "audio",
  );
});
test("query-bounded responses are not rewritten into invented whole-file URLs", () => {
  const url =
    "https://r1.googlevideo.com/videoplayback?id=clip&sig=a%2Fb%20C&range=0-999&clen=9000&mime=video%2Fmp4";
  assert.equal(
    mediaSource(response(url, "application/octet-stream", 206)),
    null,
  );
  assert.equal(
    mediaSource(response(url.replace("&clen=9000", ""), "video/mp4", 206)),
    null,
  );
  assert.equal(
    mediaSource(
      response(
        url.replace("r1.googlevideo.com", "other.example"),
        "video/mp4",
        206,
      ),
    ),
    null,
  );
});
test("whole-file URLs retain every query byte including repeated and empty parameters", () => {
  const url =
    "https://r1.googlevideo.com/videoplayback?id=clip&sig=a%2Fb%20C&mime=video%2Fmp4&x=a+b&x=a%20b&empty=&";
  const result = mediaSource(response(url, "video/mp4", 206));
  assert.equal(result.url, url);
  assert.equal(result.group, "clip");
  assert.equal(mediaSource(response(`${url}range=`, "video/mp4", 206)), null);
});
test("HLS and DASH manifests are distinct from media fragments", () => {
  assert.equal(
    mediaSource(
      response("https://cdn.example/master", "application/vnd.apple.mpegurl"),
    ).kind,
    "hls",
  );
  assert.equal(
    mediaSource(response("https://cdn.example/manifest.mpd", "application/xml"))
      .kind,
    "dash",
  );
  for (const url of [
    "https://cdn.example/seg-12.mp4",
    "https://cdn.example/segment.m4s",
    "https://cdn.example/clip.mp4?sq=3",
  ])
    assert.equal(mediaSource(response(url, "video/mp4")), null);
});
test("stale and different-document candidates cannot leak into a new player", () => {
  const sample = {
    url: "https://cdn.example/video",
    kind: "video",
    documentId: "first",
    observed_at: 1000,
  };
  assert.equal(availableSources([sample], "first", 2000).length, 1);
  assert.equal(availableSources([sample], "second", 2000).length, 0);
  assert.equal(availableSources([sample], "first", 1300000).length, 0);
});
test("credentials, non-HTTP, failed responses and POST-only playback are not downloadable file candidates", () => {
  for (const url of [
    "file:///private/movie.mp4",
    "https://name:password@cdn.example/movie.mp4",
  ])
    assert.equal(mediaSource(response(url, "video/mp4")), null);
  assert.equal(
    mediaSource(response("https://cdn.example/a", "video/mp4", 403)),
    null,
  );
  assert.equal(
    mediaSource({
      ...response("https://cdn.example/a", "video/mp4"),
      method: "POST",
    }),
    null,
  );
});
