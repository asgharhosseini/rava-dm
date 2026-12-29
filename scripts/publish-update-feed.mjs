import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const repo = process.env.GITHUB_REPOSITORY || "asgharhosseini/rava-dm";
const tag = process.env.RELEASE_TAG || process.argv[2];
if (!/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?$/.test(tag || ""))
  throw new Error("Invalid application tag");
const gh = (...args) =>
  execFileSync("gh", [...args, "--repo", repo], {
    encoding: "utf8",
    windowsHide: true,
  });
const release = JSON.parse(
  gh("release", "view", tag, "--json", "assets,body,publishedAt,isDraft"),
);
if (release.isDraft) throw new Error("Do not advertise draft updates");
const version = JSON.parse(await readFile("package.json", "utf8")).version;
if (tag !== `v${version}`)
  throw new Error("Feed version must match the built app");
const directory = path.resolve(".local/update-feed");
await mkdir(directory, { recursive: true });
const platforms = {};
for (const [platform, match] of [
  ["windows-x86_64", (n) => n.endsWith("_x64-setup.exe")],
  ["darwin-x86_64", (n) => n.endsWith(".app.tar.gz")],
]) {
  const asset = release.assets.find((a) => match(a.name));
  if (!asset || !release.assets.some((a) => a.name === asset.name + ".sig"))
    throw new Error(`Missing signed artifact for ${platform}`);
  gh(
    "release",
    "download",
    tag,
    "--pattern",
    asset.name + ".sig",
    "--dir",
    directory,
    "--clobber",
  );
  platforms[platform] = {
    url: asset.url,
    signature: (
      await readFile(path.join(directory, asset.name + ".sig"), "utf8")
    ).trim(),
  };
}
platforms["darwin-aarch64"] = platforms["darwin-x86_64"];
const file = path.join(directory, "latest.json");
await writeFile(
  file,
  JSON.stringify(
    { version, notes: release.body, pub_date: release.publishedAt, platforms },
    null,
    2,
  ) + "\n",
);
try {
  gh("release", "view", "rava-updates");
} catch {
  gh(
    "release",
    "create",
    "rava-updates",
    "--target",
    process.env.GITHUB_SHA || "main",
    "--title",
    "Rava application update channel",
    "--notes",
    "Signed application updates only. Browser extension releases do not change this feed.",
    "--prerelease",
    "--latest=false",
  );
}
gh("release", "upload", "rava-updates", file, "--clobber");
console.log(
  `Published signed application feed ${version} for ${Object.keys(platforms).join(", ")}`,
);
