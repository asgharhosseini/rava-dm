import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [tool, ...args] = process.argv.slice(2);
if (!["cargo", "tauri", "node"].includes(tool))
  throw new Error(
    "Usage: node scripts/with-toolchain.mjs <cargo|tauri|node> [arguments]",
  );
const env = { ...process.env };
// Windows environment keys are case-insensitive, while a JS object is not.
// Keep exactly one PATH key before prepending a local toolchain.
const inheritedPath =
  Object.entries(env).find(([key]) => key.toLowerCase() === "path")?.[1] || "";
for (const key of Object.keys(env)) {
  if (key.toLowerCase() === "path") delete env[key];
}
env.PATH = inheritedPath;
const win = process.platform === "win32";
const cargoHome = path.join(root, ".tools", "cargo");
const cargoBin = path.join(cargoHome, "bin");
const localCargo = existsSync(path.join(cargoBin, win ? "cargo.exe" : "cargo"));
if (localCargo) {
  env.CARGO_HOME = cargoHome;
  env.RUSTUP_HOME = path.join(root, ".tools", "rustup");
  env.PATH = cargoBin + path.delimiter + env.PATH;
}
const msvc = path.join(root, ".tools", "msvc");
if (win && existsSync(path.join(msvc, "VC", "Tools", "MSVC"))) {
  const latest = (directory) =>
    readdirSync(directory, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d/.test(d.name))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .at(-1);
  const toolsVersion = latest(path.join(msvc, "VC", "Tools", "MSVC"));
  const tools = path.join(msvc, "VC", "Tools", "MSVC", toolsVersion);
  const sdk = path.join(msvc, "Windows Kits", "10");
  const sdkVersion = latest(path.join(sdk, "Lib"));
  const compiler = path.join(tools, "bin", "Hostx64", "x64");
  env.PATH = [
    compiler,
    path.join(sdk, "bin", sdkVersion, "x64"),
    env.PATH,
  ].join(path.delimiter);
  env.INCLUDE = [
    path.join(tools, "include"),
    ...["ucrt", "shared", "um", "winrt", "cppwinrt"].map((name) =>
      path.join(sdk, "Include", sdkVersion, name),
    ),
  ].join(";");
  env.LIB = [
    path.join(tools, "lib", "x64"),
    ...["ucrt", "um"].map((name) =>
      path.join(sdk, "Lib", sdkVersion, name, "x64"),
    ),
  ].join(";");
  env.VSCMD_ARG_HOST_ARCH = "x64";
  env.VSCMD_ARG_TGT_ARCH = "x64";
  env.VCToolsInstallDir = tools + "\\";
  env.VCToolsVersion = toolsVersion;
  env.WindowsSdkDir = sdk + "\\";
  env.WindowsSDKVersion = sdkVersion + "\\";
  env.CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = path.join(
    compiler,
    "link.exe",
  );
  env.CC = path.join(compiler, "cl.exe");
}
// Invoke the JS entry directly to avoid shell interpretation of user arguments.
const command =
  tool !== "cargo"
    ? process.execPath
    : localCargo
      ? path.join(cargoBin, win ? "cargo.exe" : "cargo")
      : "cargo";
const toolArgs =
  tool === "tauri"
    ? [
        path.join(root, "node_modules", "@tauri-apps", "cli", "tauri.js"),
        ...args,
      ]
    : args;
const child = spawn(command, toolArgs, {
  cwd: root,
  env,
  stdio: "inherit",
  windowsHide: true,
});
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
