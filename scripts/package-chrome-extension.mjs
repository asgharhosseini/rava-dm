import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { zipSync } from "fflate";
import { createHash } from "node:crypto";

const source = path.resolve("extensions/dist/chromium");
const identity = JSON.parse(await readFile("extensions/identity.json", "utf8"));
const manifest = JSON.parse(
  await readFile(path.join(source, "manifest.json"), "utf8"),
);
if (
  manifest.version !== identity.version ||
  manifest.key !== identity.chromium.key
)
  throw new Error("Run npm run extension:build before packaging");
const files = {};
for (const name of (await readdir(source)).sort()) {
  const contents = await readFile(path.join(source, name));
  files[name] = new Uint8Array(contents);
}
files["INSTALL.fa.txt"] = new TextEncoder().encode(
  `نصب Rava Connect برای کروم\n\n۱. این ZIP را در پوشه‌ای ثابت استخراج کنید.\n۲. در کروم chrome://extensions را باز کنید.\n۳. Developer mode را روشن کنید و Load unpacked را بزنید.\n۴. همان پوشه‌ای را انتخاب کنید که manifest.json در آن قرار دارد.\n۵. در برنامهٔ Rava بخش افزونهٔ مرورگر را باز کنید، Chrome را انتخاب و این شناسه را وارد کنید:\n${identity.chromium.id}\n۶. در افزونه Check connection را بزنید.\n\nشناسهٔ افزونه ثابت است؛ کلید داخل manifest عمومی است و رمز یا توکن نیست.\nاین بسته هنوز در Chrome Web Store منتشر نشده و از روش استاندارد Load unpacked نصب می‌شود.\nراهنمای کامل: https://github.com/asgharhosseini/rava-dm/blob/main/docs/browser-extension.md\nحمایت مالی: https://donofa.ir/asgharhosseiniv\n`,
);
files["SETUP.md"] = new TextEncoder().encode(
  `# Rava Connect for Chrome ${identity.version}\n\nExtract to a permanent directory. Open chrome://extensions, enable Developer mode, click Load unpacked and select this directory (the one containing manifest.json). In Rava's Browser extension screen, register Chrome with ID \`${identity.chromium.id}\`. Then open Rava Connect and click Check connection.\n\nRequires Rava desktop 0.4.0 or later. Automatic capture stays off by default. This is a developer-mode package, not a Chrome Web Store listing. Do not delete the extracted folder while the extension is installed.\n\n[Full setup guide](https://github.com/asgharhosseini/rava-dm/blob/main/docs/browser-extension.md) · [Support](https://donofa.ir/asgharhosseiniv)\n`,
);
const destination = path.resolve(".local/release");
await mkdir(destination, { recursive: true });
const filename = `Rava-Connect-Chrome-${identity.version}.zip`;
const archive = zipSync(files, { level: 6, mtime: new Date(2020, 0, 1) });
await writeFile(path.join(destination, filename), archive);
await writeFile(
  path.join(destination, filename + ".sha256"),
  `${createHash("sha256").update(archive).digest("hex")}  ${filename}\n`,
);
console.log(`Built ${filename}; Chrome ID ${identity.chromium.id}`);
