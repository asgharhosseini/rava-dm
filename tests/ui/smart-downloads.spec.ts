import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { mockEngine } from "./helpers";
const output = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";

test("completion preferences and a per-download override persist without executing an action", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("tab", { name: "After completion", exact: true })
    .click();
  await expect(
    page.getByLabel("After this download completes", { exact: true }),
  ).toHaveValue("none");
  await page
    .getByLabel("After this download completes", { exact: true })
    .selectOption("shutdown");
  await page
    .getByLabel("Cancellation countdown (seconds)", { exact: true })
    .fill("120");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  const snapshot = await invoke(page, "snapshot");
  expect(snapshot.settings.download_end_action).toBe("shutdown");
  expect(snapshot.settings.end_action_delay).toBe(120);
  await page.goto("/?download=test-1");
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await page
    .getByLabel("After this download completes", { exact: true })
    .selectOption("none");
  await page
    .getByRole("button", { name: "Save completion action", exact: true })
    .click();
  expect((await invoke(page, "snapshot")).downloads[0].end_action).toBe("none");
});

test("independent completion warning shows waiting, countdown, error and cancellable Escape", async ({
  page,
}) => {
  await mockEngine(page, false, 0, false, { language: "fa", theme: "dark" });
  await page.setViewportSize({ width: 440, height: 280 });
  await page.goto("/?end-action=1");
  const notice = {
    event: {
      id: "fixture",
      download_id: "owned",
      queue: "Work",
      name: "ویدیوی آزمایشی خودمان",
      source: "queue",
      action: "shutdown",
    },
    execute_at: null,
    error: null,
  };
  await invoke(page, "test_end_action", { notice });
  await expect(page.getByRole("status")).toContainText("منتظر پایان دانلودها");
  await invoke(page, "test_end_action", {
    notice: { ...notice, execute_at: Math.floor(Date.now() / 1000) + 60 },
  });
  await expect(page.getByRole("status")).toContainText("اجرا تا");
  await expect(
    page.getByRole("button", { name: "لغو اقدام", exact: true }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.documentElement.scrollHeight <= innerHeight,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `${output}/completion-action-persian-440.png`,
  });
  await invoke(page, "test_end_action", {
    notice: { ...notice, error: "Permission declined (synthetic fixture)" },
  });
  await expect(page.getByRole("alert")).toContainText("اقدام اجرا نشد");
  await page.keyboard.press("Escape");
  expect((await invoke(page, "snapshot")).end_action).toBeNull();
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1).command),
  ).toBe("cancel_end_action");
});
test.beforeAll(async () => {
  await mkdir(output, { recursive: true });
});
async function invoke(
  page: Page,
  command: string,
  args: Record<string, unknown> = {},
) {
  return page.evaluate(
    ({ command, args }) =>
      (window as any).__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
}

test("compact native view uses accessible tabs, retains edits and fits a 460x430 window", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await page.setViewportSize({ width: 460, height: 430 });
  await page.goto("/?download=test-1");
  await expect(
    page.getByRole("tab", { name: "Progress", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("progressbar")).toBeVisible();
  expect(
    await page
      .locator(".standalone-content")
      .evaluate((el) => el.scrollHeight <= el.clientHeight),
  ).toBe(true);
  await page.screenshot({ path: `${output}/compact-progress-460.png` });
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await page
    .getByLabel("Speed limit per download (KiB/s)", { exact: true })
    .fill("777");
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  await expect(
    page.getByText("https://example.com/resources.zip", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Progress", exact: true }).click();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("tab", { name: "Details", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "Settings", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByLabel("Speed limit per download (KiB/s)", { exact: true }),
  ).toHaveValue("777");
  await page.screenshot({ path: `${output}/compact-settings-460.png` });
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1).command),
  ).toBe("close_progress_window");
});
function time(offset: number) {
  const d = new Date(Date.now() + offset);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

test("workspace opens native progress without a modal and keeps completed details available", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await page.goto("/");
  await page
    .locator(".file-cell")
    .filter({ hasText: "Design-resources.zip" })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).controlCalls.filter(
            (c: any) => c.command === "open_progress_window",
          ).length,
      ),
    )
    .toBe(1);
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1).args.id),
  ).toBe("test-1");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator(".file-cell")
    .filter({ hasText: "Project-reference.pdf" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Download details", exact: true }),
  ).toBeVisible();
});

test("queue profiles persist concurrency, order and schedule; selected start respects other holds and manual pauses", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Manage queues", exact: true })
    .click();
  await page.getByLabel("Queue name", { exact: true }).fill("Work");
  await page.getByRole("button", { name: "Create queue", exact: true }).click();
  await page
    .getByRole("button", { name: "Queue settings: Work", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Queue settings",
    exact: true,
  });
  await dialog
    .getByLabel("Concurrent downloads in this queue", { exact: true })
    .fill("2");
  await dialog
    .getByLabel("Queue execution order", { exact: true })
    .selectOption("newest");
  await dialog
    .getByLabel("After the entire queue completes", { exact: true })
    .selectOption("sleep");
  await dialog
    .getByLabel("Enable this queue schedule", { exact: true })
    .check();
  await dialog.getByLabel("Start time", { exact: true }).fill(time(3600000));
  await dialog
    .getByLabel("Stop time (optional)", { exact: true })
    .fill(time(7200000));
  await page.screenshot({ path: `${output}/queue-settings-1365.png` });
  await dialog
    .getByRole("button", { name: "Save queue settings", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  let snapshot = await invoke(page, "snapshot");
  expect(snapshot.settings.queue_options.Work.max_downloads).toBe(2);
  expect(snapshot.settings.queue_options.Work.order).toBe("newest");
  expect(snapshot.settings.queue_options.Work.end_action).toBe("sleep");
  expect(snapshot.settings.queue_options.Work.schedule.enabled).toBe(true);
  await page
    .getByRole("button", { name: "Rename queue: Work", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Queue name", { exact: true })
    .fill("Research");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Pause queue: Research", exact: true })
    .click();
  await page.getByRole("button", { name: "Pause all", exact: true }).click();
  await page
    .getByLabel("Choose queue", { exact: true })
    .selectOption("Main queue");
  await page
    .getByRole("button", { name: "Start selected queue", exact: true })
    .click();
  snapshot = await invoke(page, "snapshot");
  expect(snapshot.settings.queue_options.Research.schedule.enabled).toBe(false);
  expect(snapshot.settings.queue_options.Research.end_action).toBe("sleep");
  expect(snapshot.settings.queue_options.Work).toBeUndefined();
  expect(snapshot.settings.downloads_paused).toBe(false);
  expect(snapshot.settings.paused_queues).toContain("Research");
  expect(snapshot.downloads.find((j: any) => j.id === "test-3").status).toBe(
    "paused",
  );
  await page.screenshot({ path: `${output}/queue-management-1365.png` });
});

test("naming and native-window preferences save without changing existing filenames", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByLabel("File naming", { exact: true })
    .selectOption("page_title");
  await page
    .getByLabel("Open an independent window when a download starts", {
      exact: true,
    })
    .uncheck();
  await page
    .getByLabel("Keep new download windows on top by default", { exact: true })
    .check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  const snapshot = await invoke(page, "snapshot");
  expect(snapshot.settings.naming_mode).toBe("page_title");
  expect(snapshot.settings.progress_auto_open).toBe(false);
  expect(snapshot.settings.progress_always_on_top).toBe(true);
  expect(snapshot.downloads[0].filename).toBe("Design-resources.zip");
});

test("a suggested browser filename follows metadata until the user edits it", async ({
  page,
}) => {
  await mockEngine(page, false, 0, false);
  await page.goto("/");
  await page.evaluate(() => {
    (window as any).previewFilenameOverride = "Useful lecture.mp4";
  });
  await invoke(page, "add_download", {
    request: {
      url: "https://example.test/videoplayback",
      filename: "videoplayback.bin",
      filename_is_suggestion: true,
      page_title: "Useful lecture",
    },
  });
  const dialog = page.getByRole("dialog", {
    name: "Review download",
    exact: true,
  });
  await expect(dialog.getByLabel("File name", { exact: true })).toHaveValue(
    "Useful lecture.mp4",
  );
  await dialog
    .getByLabel("File name", { exact: true })
    .fill("My edited lecture.mp4");
  await dialog
    .getByRole("button", { name: "Confirm download", exact: true })
    .click();
  const calls = await page.evaluate(() =>
    (window as any).controlCalls.filter(
      (c: any) => c.command === "confirm_intake",
    ),
  );
  expect(calls[0].args.request.filename).toBe("My edited lecture.mp4");
  expect(calls[0].args.request.filename_is_suggestion).toBe(false);
});

test("standalone Persian progress fits narrow windows and reports a missing job", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false, { language: "fa", theme: "dark" });
  await page.goto("/?download=test-3");
  const panel = page.getByRole("main", { name: "پیشرفت دانلود", exact: true });
  await expect(panel).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "تنظیمات", exact: true }).click();
  await page.getByLabel("همیشه روی سایر پنجره‌ها", { exact: true }).check();
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1).command),
  ).toBe("set_progress_window_on_top");
  await page.getByRole("tab", { name: "پیشرفت", exact: true }).click();
  for (const viewport of [
    { width: 820, height: 720 },
    { width: 390, height: 844 },
    { width: 390, height: 430 },
  ]) {
    await page.setViewportSize(viewport);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `${output}/native-progress-persian-${viewport.width}-${viewport.height}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("tab", { name: "پیشرفت", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "تنظیمات", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "پیشرفت", exact: true }),
  ).toBeFocused();
  await invoke(page, "test_offline");
  await expect(page.getByRole("alert")).toContainText("موتور دانلود");
  await page.goto("/?download=missing");
  await expect(page.getByRole("alert")).toContainText("دیگر در فهرست نیست");
});
