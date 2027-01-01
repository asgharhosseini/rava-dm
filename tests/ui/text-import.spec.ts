import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { mockEngine } from "./helpers";
const screenshots = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
test.beforeAll(async () => {
  await mkdir(screenshots, { recursive: true });
});
async function start(page: Page) {
  await mockEngine(page, false, 0, false);
  await page.goto("/");
  await expect(
    page.getByText("Engine connected", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New download", exact: true }).click();
  return page.getByRole("dialog", { name: "New download", exact: true });
}
const opaque =
  "https://example.com/a.bin?x=one,two;three&token=a%2Bb&empty=&x=2#part";

test("custom-separated import previews exact links, deduplicates and requires explicit invalid-entry skipping", async ({
  page,
}) => {
  const dialog = await start(page);
  await dialog
    .getByLabel("Link separator", { exact: true })
    .selectOption("custom");
  await dialog
    .getByLabel("Download links", { exact: true })
    .fill(
      `${opaque}||https://example.com/b.bin||${opaque}||bad entry||file:///C:/bad`,
    );
  await expect(
    dialog.getByRole("button", { name: "Review download", exact: true }),
  ).toBeDisabled();
  await dialog.getByLabel("Custom separator text", { exact: true }).fill("||");
  await expect(dialog.getByRole("status")).toContainText("2 valid links");
  await expect(dialog.getByRole("status")).toContainText(
    "1 duplicates removed",
  );
  await expect(dialog.getByRole("status")).toContainText("2 invalid entries");
  await dialog.getByText("Detected link preview", { exact: true }).click();
  await expect(dialog.getByText(opaque, { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).controlCalls.filter(
        (c: any) => c.command === "add_download",
      ),
    ),
  ).toHaveLength(0);
  await dialog
    .getByLabel("Import valid links only; skip invalid entries", {
      exact: true,
    })
    .check();
  await page.screenshot({ path: `${screenshots}/text-import-1365.png` });
  await dialog
    .getByRole("button", { name: "Review download", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Review download", exact: true }),
  ).toBeVisible();
  const requests = await page.evaluate(() =>
    (window as any).controlCalls
      .filter((c: any) => c.command === "add_download")
      .map((c: any) => c.args.request.url),
  );
  expect(requests).toEqual([opaque, "https://example.com/b.bin"]);
  expect(
    await page.evaluate(
      async () =>
        (await (window as any).__TAURI_INTERNALS__.invoke("snapshot"))
          .downloads,
    ),
  ).toHaveLength(0);
});

test("TXT import supports Persian separators, BOM and oversized-file recovery", async ({
  page,
}) => {
  const dialog = await start(page);
  const input = dialog.locator('input[type="file"]');
  await input.setInputFiles({
    name: "too-large.txt",
    mimeType: "text/plain",
    buffer: Buffer.alloc(1024 * 1024 + 1, 97),
  });
  await expect(dialog.getByRole("alert")).toContainText("no larger than 1 MiB");
  await input.setInputFiles({
    name: "links.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "\uFEFFhttps://example.com/a;https://example.com/b؛https://example.com/a\r\nhttps://example.com/c",
    ),
  });
  await dialog
    .getByLabel("Link separator", { exact: true })
    .selectOption("semicolon");
  await expect(dialog.getByRole("status")).toContainText("3 valid links");
  await expect(dialog.getByRole("status")).toContainText(
    "1 duplicates removed",
  );
  await expect(dialog.getByRole("status")).toContainText("0 invalid entries");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Review download", exact: true }),
  ).toBeEnabled();
  await dialog
    .getByLabel("Link separator", { exact: true })
    .selectOption("comma");
  await dialog
    .getByLabel("Download links", { exact: true })
    .fill("https://example.com/a،https://example.com/b,https://example.com/c");
  await expect(dialog.getByRole("status")).toContainText("3 valid links");
});

test("free text extraction and batch limits remain reviewable before any intake", async ({
  page,
}) => {
  const dialog = await start(page);
  await dialog
    .getByLabel("Link separator", { exact: true })
    .selectOption("text");
  await dialog
    .getByLabel("Download links", { exact: true })
    .fill(
      `First <${opaque}> then "https://example.com/b.bin" and again ${opaque}`,
    );
  await expect(dialog.getByRole("status")).toContainText("2 valid links");
  await expect(dialog.getByRole("status")).toContainText(
    "1 duplicates removed",
  );
  await dialog
    .getByLabel("Download links", { exact: true })
    .fill(
      Array.from({ length: 101 }, (_, i) => `https://example.com/${i}`).join(
        "\n",
      ),
    );
  await expect(dialog.getByRole("alert")).toContainText("100");
  await expect(
    dialog.getByRole("button", { name: "Review download", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Download links", { exact: true })
    .fill("https://example.com/a\thttps://example.com/b https://example.com/c");
  await dialog
    .getByLabel("Link separator", { exact: true })
    .selectOption("whitespace");
  await expect(dialog.getByRole("status")).toContainText("3 valid links");
  await expect(
    dialog.getByRole("button", { name: "Review download", exact: true }),
  ).toBeEnabled();
});

test("Persian text import fits 820 and 390 widths with keyboard-accessible preview", async ({
  page,
}) => {
  await start(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fa");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await page.getByRole("button", { name: "دانلود جدید", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "دانلود جدید", exact: true });
  await dialog
    .getByLabel("جداکنندهٔ لینک‌ها", { exact: true })
    .selectOption("custom");
  await dialog.getByLabel("متن جداکنندهٔ دلخواه", { exact: true }).fill("||");
  await dialog
    .getByRole("textbox", { name: "لینک‌های دانلود", exact: true })
    .fill(`${opaque}||https://example.com/b.bin||اشتباه`);
  const preview = dialog.getByText("پیش‌نمایش لینک‌های شناسایی‌شده", {
    exact: true,
  });
  await preview.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText(opaque, { exact: true })).toBeVisible();
  for (const viewport of [
    { width: 820, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await preview.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${screenshots}/text-import-persian-${viewport.width}.png`,
    });
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
