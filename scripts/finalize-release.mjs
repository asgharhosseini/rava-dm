import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const tag = process.env.RELEASE_TAG || process.argv[2];
if (!/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?$/.test(tag || ""))
  throw new Error("Provide a valid release tag");
const repo = process.env.GITHUB_REPOSITORY || "asgharhosseini/rava-dm";
const { assets } = JSON.parse(
  execFileSync(
    "gh",
    ["release", "view", tag, "--repo", repo, "--json", "assets"],
    { encoding: "utf8", windowsHide: true },
  ),
);
const files = assets
  .filter((asset) => asset.state === "uploaded" && !asset.name.endsWith(".txt"))
  .sort((a, b) => a.name.localeCompare(b.name));
if (
  !files.some((f) => f.name.endsWith("-setup.exe")) ||
  !files.some((f) => f.name.endsWith(".dmg"))
)
  throw new Error(
    "Both platform installers must be uploaded before finalizing",
  );
for (const file of files)
  if (!/^sha256:[a-f0-9]{64}$/.test(file.digest || ""))
    throw new Error(`Missing published SHA-256: ${file.name}`);
const extension = (file) => file.name.startsWith("Rava-Connect-");
const groups = {
  "SHA256SUMS.txt": files,
  "SHA256SUMS-win32.txt": files.filter(
    (file) =>
      extension(file) ||
      file.name.includes("windows-") ||
      file.name.endsWith("-setup.exe"),
  ),
  "SHA256SUMS-darwin.txt": files.filter(
    (file) =>
      extension(file) ||
      file.name.includes("macos-") ||
      file.name.endsWith(".dmg"),
  ),
};
const directory = path.resolve(".local/final-checksums");
await mkdir(directory, { recursive: true });
const paths = [];
for (const [name, selected] of Object.entries(groups)) {
  const file = path.join(directory, name);
  await writeFile(
    file,
    selected
      .map((asset) => `${asset.digest.slice(7)}  ${asset.name}`)
      .join("\n") + "\n",
  );
  paths.push(file);
}
// Reconcile shared extension hashes after both platform uploads. This also
// protects older, timestamped ZIP builds from a cross-platform manifest race.
execFileSync(
  "gh",
  ["release", "upload", tag, "--repo", repo, "--clobber", ...paths],
  { stdio: "inherit", windowsHide: true },
);
console.log(
  `Verified canonical checksum manifests for ${files.length} published assets.`,
);
