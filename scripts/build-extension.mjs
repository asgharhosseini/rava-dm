import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const identity = JSON.parse(
  await readFile(path.join(root, "extensions/identity.json"), "utf8"),
);
const common = {
  manifest_version: 3,
  name: "Rava Connect",
  version: identity.version,
  description: "Send downloads and page links to Rava Download Manager.",
  homepage_url: "https://github.com/asgharhosseini",
  permissions: [
    "nativeMessaging",
    "contextMenus",
    "downloads",
    "storage",
    "activeTab",
    "scripting",
    "webRequest",
    "alarms",
  ],
  host_permissions: ["http://*/*", "https://*/*"],
  content_scripts: [
    {
      matches: ["http://*/*", "https://*/*"],
      js: ["video.js"],
      all_frames: true,
      run_at: "document_idle",
    },
  ],
  icons: { 32: "icon32.png", 48: "icon48.png", 128: "icon128.png" },
  action: {
    default_popup: "popup.html",
    default_title: "Rava Connect",
    default_icon: { 32: "icon32.png", 48: "icon48.png" },
  },
};
for (const browser of ["chromium", "firefox"]) {
  const output = path.join(root, "extensions", "dist", browser);
  await mkdir(output, { recursive: true });
  await cp(path.join(root, "extensions", "shared"), output, {
    recursive: true,
  });
  const manifest = { ...common };
  if (browser === "chromium") {
    manifest.background = { service_worker: "background.js", type: "module" };
    manifest.key = identity.chromium.key;
  } else {
    manifest.background = { scripts: ["background-firefox.js"] };
    manifest.browser_specific_settings = {
      gecko: {
        id: "rava@asgharhosseini.github.io",
        strict_min_version: "128.0",
        data_collection_permissions: { required: ["none"] },
      },
    };
    const protocol = (
      await readFile(path.join(root, "extensions/shared/protocol.js"), "utf8")
    ).replaceAll("export ", "");
    const background = (
      await readFile(path.join(root, "extensions/shared/background.js"), "utf8")
    ).replace(/^import[\s\S]*?from\s+["'][^"']+["'];\r?\n/gm, "");
    const capture = (
      await readFile(path.join(root, "extensions/shared/capture.js"), "utf8")
    ).replaceAll("export ", "");
    const media = (
      await readFile(path.join(root, "extensions/shared/media.js"), "utf8")
    ).replaceAll("export ", "");
    const sites = (
      await readFile(
        path.join(root, "extensions/shared/site-sources.js"),
        "utf8",
      )
    ).replaceAll("export ", "");
    await writeFile(
      path.join(output, "background-firefox.js"),
      `${protocol}\n${capture}\n${media}\n${sites}\n${background}`,
    );
  }
  await cp(
    path.join(root, "src-tauri/icons/32x32.png"),
    path.join(output, "icon32.png"),
  );
  await cp(
    path.join(root, "src-tauri/icons/64x64.png"),
    path.join(output, "icon48.png"),
  );
  await cp(
    path.join(root, "src-tauri/icons/128x128.png"),
    path.join(output, "icon128.png"),
  );
  await writeFile(
    path.join(output, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(`Built ${path.relative(root, output)}`);
}
