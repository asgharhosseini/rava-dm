import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { zipSync } from "fflate";

const host = execFileSync("rustc", ["-vV"], {
  encoding: "utf8",
  windowsHide: true,
}).match(/^host: (.+)$/m)?.[1];
const target = process.env.RAVA_RELEASE_TARGET || host;
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const extensionVersion = JSON.parse(
  await readFile("extensions/identity.json", "utf8"),
).version;
const release = path.resolve(".local/release");
// ZIP stores local DOS date fields. A fixed local date produces identical
// extension archives on both CI platforms, including across time zones.
const zipOptions = { level: 6, mtime: new Date(2020, 0, 1, 0, 0, 0) };
await mkdir(release, { recursive: true });
async function collect(directory, prefix = "") {
  const files = {};
  const entries = (await readdir(directory, { withFileTypes: true })).sort(
    (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  for (const item of entries) {
    const name = prefix + item.name;
    if (item.isDirectory())
      Object.assign(
        files,
        await collect(path.join(directory, item.name), name + "/"),
      );
    else if (item.isFile())
      files[name] = new Uint8Array(
        await readFile(path.join(directory, item.name)),
      );
  }
  return files;
}
const extensions = await collect(path.resolve("extensions/dist"));
extensions["SETUP.md"] = new Uint8Array(
  await readFile("docs/browser-extension.md"),
);
await writeFile(
  path.join(release, `Rava-Connect-${extensionVersion}.zip`),
  zipSync(extensions, zipOptions),
);

if (process.platform === "win32") {
  const exe = path.resolve("target/release/rava.exe");
  const files = {
    "Rava.exe": new Uint8Array(await readFile(exe)),
    "rava-native.exe": new Uint8Array(
      await readFile(`src-tauri/binaries/rava-native-${target}.exe`),
    ),
    "rava-cli.exe": new Uint8Array(
      await readFile(`src-tauri/binaries/rava-cli-${target}.exe`),
    ),
    "LICENSE.txt": new Uint8Array(await readFile("LICENSE")),
    "SETUP.md": new Uint8Array(await readFile("docs/browser-extension.md")),
  };
  await writeFile(
    path.join(release, `Rava-${version}-windows-x64-portable.zip`),
    zipSync(files, zipOptions),
  );
  const nsis = path.resolve("target/release/bundle/nsis");
  for (const file of await readdir(nsis))
    if (file.endsWith(".exe") || file.endsWith(".exe.sig"))
      await cp(path.join(nsis, file), path.join(release, file));
} else if (process.platform === "darwin") {
  const bundle = path.resolve("target", target, "release/bundle");
  for (const file of await readdir(path.join(bundle, "dmg")))
    if (file.endsWith(".dmg"))
      await cp(path.join(bundle, "dmg", file), path.join(release, file));
  execFileSync("ditto", [
    "-c",
    "-k",
    "--sequesterRsrc",
    "--keepParent",
    path.join(bundle, "macos/Rava.app"),
    path.join(release, `Rava-${version}-macos-universal.app.zip`),
  ]);
  for (const file of await readdir(path.join(bundle, "macos")))
    if (file.endsWith(".tar.gz") || file.endsWith(".tar.gz.sig"))
      await cp(path.join(bundle, "macos", file), path.join(release, file));
}
const sums = [];
for (const file of (await readdir(release)).filter(
  (file) => !file.endsWith(".txt"),
)) {
  const data = await readFile(path.join(release, file));
  sums.push(`${createHash("sha256").update(data).digest("hex")}  ${file}`);
}
await writeFile(
  path.join(release, `SHA256SUMS-${process.platform}.txt`),
  sums.join("\n") + "\n",
);
console.log(`Release assets: ${release}`);
