import { execFileSync } from "node:child_process";
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

const host = execFileSync("rustc", ["-vV"], {
  encoding: "utf8",
  windowsHide: true,
}).match(/^host: (.+)$/m)?.[1];
if (!host) throw new Error("Cannot determine the Rust host target");
const target = process.env.TAURI_ENV_TARGET_TRIPLE || host;
const targets =
  target === "universal-apple-darwin"
    ? ["aarch64-apple-darwin", "x86_64-apple-darwin"]
    : [target];
const directory = path.resolve("src-tauri/binaries");
await mkdir(directory, { recursive: true });
for (const triple of targets) {
  const args = [
    "build",
    "--locked",
    "--release",
    "--target",
    triple,
    "-p",
    "rava-cli",
    "-p",
    "rava-native",
  ];
  const env = { ...process.env };
  if (triple.includes("windows-msvc"))
    env.CARGO_ENCODED_RUSTFLAGS = ["-C", "target-feature=+crt-static"].join(
      "\x1f",
    );
  execFileSync("cargo", args, { env, stdio: "inherit", windowsHide: true });
  for (const binary of ["rava-native", "rava-cli"]) {
    const ext = triple.includes("windows") ? ".exe" : "";
    await cp(
      path.resolve("target", triple, "release", binary + ext),
      path.join(directory, `${binary}-${triple}${ext}`),
    );
  }
}
if (target === "universal-apple-darwin") {
  for (const binary of ["rava-native", "rava-cli"])
    execFileSync(
      "lipo",
      [
        "-create",
        ...targets.map((triple) => path.join(directory, `${binary}-${triple}`)),
        "-output",
        path.join(directory, `${binary}-${target}`),
      ],
      { stdio: "inherit" },
    );
}
console.log(`Prepared native tools for ${target}`);
