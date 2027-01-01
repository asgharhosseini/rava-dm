import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { mockEngine } from "./helpers";
const screenshots = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
test.beforeAll(async () => {
  await mkdir(screenshots, { recursive: true });
});
async function start(page: Page) {
  await mockEngine(page, true, 0, false);
  await page.goto("/");
  await expect(page.locator("tbody tr")).toHaveCount(3);
}
async function command(
  page: Page,
  name: string,
  args: Record<string, unknown> = {},
) {
  return page.evaluate(
    ({ name, args }) => (window as any).__TAURI_INTERNALS__.invoke(name, args),
    { name, args },
  );
}
async function queue(page: Page, name: string) {
  await page
    .getByRole("button", { name: "Manage queues", exact: true })
    .click();
  await page.getByLabel("Queue name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create queue", exact: true }).click();
  await expect(
    page
      .locator(".queue-description strong")
      .filter({ hasText: new RegExp(`^${name}$`) }),
  ).toBeVisible();
}

test("completion notices are sequential, never autorun files, and Open With cancellation keeps the dialog", async ({
  page,
}) => {
  await start(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await command(page, "test_complete", { id: "test-1" });
  await command(page, "test_complete", { id: "test-3" });
  const dialog = page.getByRole("dialog", {
    name: "Download complete",
    exact: true,
  });
  await expect(
    dialog.getByText("Design-resources.zip", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as any).controlCalls.filter((c: any) =>
          c.command.startsWith("open_"),
        ).length,
    ),
  ).toBe(0);
  await page.evaluate(() => {
    (window as any).cancelOpenWith = true;
  });
  await dialog.getByRole("button", { name: "Open with…", exact: true }).click();
  await expect(dialog).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as any).controlCalls.filter(
          (c: any) => c.command === "acknowledge_completion",
        ).length,
    ),
  ).toBe(0);
  await page.screenshot({ path: `${screenshots}/completion-dialog-1365.png` });
  await dialog
    .getByRole("button", { name: "Show in folder", exact: true })
    .click();
  await expect(
    dialog.getByText(
      "A-very-long-file-name-that-should-never-break-the-layout.mp4",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Open file", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const ack = await page.evaluate(() =>
    (window as any).controlCalls
      .filter((c: any) => c.command === "acknowledge_completion")
      .map((c: any) => c.args.id),
  );
  expect(ack).toEqual(["test-1", "test-3"]);
});

test("do-not-show persists, clears pending notices and can be re-enabled in settings", async ({
  page,
}) => {
  await start(page);
  await command(page, "test_complete", { id: "test-1" });
  await command(page, "test_complete", { id: "test-3" });
  const dialog = page.getByRole("dialog", {
    name: "Download complete",
    exact: true,
  });
  await dialog
    .getByLabel("Do not show this dialog again", { exact: true })
    .check();
  await dialog
    .locator(".modal-footer")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("tab", { name: "After completion", exact: true })
    .click();
  await expect(
    page.getByLabel("Show a dialog when a download completes", { exact: true }),
  ).not.toBeChecked();
  await page
    .getByLabel("Show a dialog when a download completes", { exact: true })
    .check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const id = await command(page, "test_new_transfer");
  await command(page, "test_complete", { id });
  await expect(
    dialog.getByText("Fresh-owned-fixture.bin", { exact: true }),
  ).toBeVisible();
});

test("independent download view applies limits and close never stops the transfer", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await page.goto("/?download=test-1");
  const progress = page.getByRole("main", {
    name: "Download progress",
    exact: true,
  });
  await expect(
    progress.getByRole("progressbar", { name: "PROGRESS", exact: true }),
  ).toHaveAttribute("value", /33\.33/);
  await progress.getByRole("tab", { name: "Settings", exact: true }).click();
  await progress
    .getByLabel("Connections per download", { exact: true })
    .selectOption("2");
  await progress
    .getByLabel("Speed limit per download (KiB/s)", { exact: true })
    .fill("512");
  await progress
    .getByRole("button", { name: "Apply download limits", exact: true })
    .click();
  expect(
    await page.evaluate(
      () =>
        (window as any).controlCalls.find(
          (c: any) => c.command === "set_download_limits",
        ).args,
    ),
  ).toEqual({ id: "test-1", connections: 2, speed: 512 });
  await progress.getByRole("tab", { name: "Progress", exact: true }).click();
  await command(page, "test_unknown_total", { id: "test-1" });
  await expect(
    progress.getByRole("progressbar", { name: "PROGRESS", exact: true }),
  ).not.toHaveAttribute("value", /.*/);
  await command(page, "test_complete", { id: "test-3" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({ path: `${screenshots}/running-download-1365.png` });
  await progress
    .locator(".standalone-header")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  expect(
    (await command(page, "snapshot")).downloads.find(
      (j: any) => j.id === "test-1",
    ).status,
  ).toBe("downloading");
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1).command),
  ).toBe("close_progress_window");
});

test("queue CRUD protects main queue, updates defaults and reassigns populated queues", async ({
  page,
}) => {
  await start(page);
  await queue(page, "Work");
  await page.getByLabel("Queue name", { exact: true }).fill("work");
  await page.getByRole("button", { name: "Create queue", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("already exists");
  await page
    .getByRole("button", { name: "Rename queue: Work", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Rename queue",
    exact: true,
  });
  await dialog.getByLabel("Queue name", { exact: true }).fill("Research");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(
    page.locator(".queue-description strong").filter({ hasText: /^Research$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove queue: Main queue", exact: true }),
  ).toBeDisabled();
  await command(page, "move_downloads", {
    ids: ["test-1"],
    target: "Research",
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Queues", exact: true }).click();
  await page
    .getByLabel("Use the last selected queue for new downloads", {
      exact: true,
    })
    .uncheck();
  await page
    .getByLabel("Default queue for new downloads", { exact: true })
    .selectOption("Research");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page
    .getByRole("button", { name: "Manage queues", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Remove queue: Research", exact: true })
    .click();
  const remove = page.getByRole("alertdialog", {
    name: "Remove queue",
    exact: true,
  });
  await expect(remove).toContainText("Files stay on disk");
  await remove
    .getByLabel("Destination queue", { exact: true })
    .selectOption("Main queue");
  await remove
    .getByRole("button", { name: "Remove queue", exact: true })
    .click();
  await expect(
    page.locator(".queue-description strong").filter({ hasText: /^Research$/ }),
  ).toHaveCount(0);
  const snapshot = await command(page, "snapshot");
  expect(snapshot.downloads.find((j: any) => j.id === "test-1").queue).toBe(
    "Main queue",
  );
  expect(snapshot.settings.default_queue).toBe("Main queue");
});

test("bulk moves preserve hidden selections and respect held destinations", async ({
  page,
}) => {
  await start(page);
  await queue(page, "Held");
  await page
    .getByRole("button", { name: "Pause queue: Held", exact: true })
    .click();
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await page
    .getByLabel("Select all visible downloads", { exact: true })
    .check();
  await page.getByLabel("Search downloads…").fill("reference");
  await page
    .getByRole("button", { name: "Move selected downloads", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Move selected downloads",
    exact: true,
  });
  await expect(dialog).toContainText("3 selected downloads");
  await dialog
    .getByLabel("Destination queue", { exact: true })
    .selectOption("Held");
  await dialog
    .getByRole("button", { name: "Move to queue", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const snapshot = await command(page, "snapshot");
  expect(snapshot.downloads.every((j: any) => j.queue === "Held")).toBe(true);
  expect(snapshot.downloads.find((j: any) => j.id === "test-1").status).toBe(
    "paused",
  );
  expect(snapshot.downloads.find((j: any) => j.id === "test-3").status).toBe(
    "paused",
  );
});

test("reset defaults is confirmed and keeps queue definitions and holds", async ({
  page,
}) => {
  await start(page);
  await queue(page, "Work");
  await page
    .getByRole("button", { name: "Pause queue: Work", exact: true })
    .click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Connections per download", { exact: true }).fill("3");
  await page
    .getByRole("tab", { name: "After completion", exact: true })
    .click();
  await page
    .getByLabel("Show a dialog when a download completes", { exact: true })
    .uncheck();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page
    .getByRole("button", { name: "Restore default settings", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "Queue definitions, queue holds and download history are kept",
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByLabel("Connections per download", { exact: true }),
  ).toHaveValue("3");
  await page
    .getByRole("button", { name: "Restore default settings", exact: true })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Restore default settings", exact: true })
    .click();
  await expect(
    page.getByLabel("Connections per download", { exact: true }),
  ).toHaveValue("8");
  await expect(
    page.getByLabel("Show a dialog when a download completes", { exact: true }),
  ).toBeChecked();
  const snapshot = await command(page, "snapshot");
  expect(snapshot.settings.saved_queues).toContain("Work");
  expect(snapshot.settings.paused_queues).toContain("Work");
  expect(snapshot.downloads.length).toBe(3);
  await page.screenshot({
    path: `${screenshots}/expanded-settings-1365.png`,
    fullPage: true,
  });
});

test("a missing completed file reports an error without acknowledging the notice", async ({
  page,
}) => {
  await start(page);
  await command(page, "test_complete", { id: "test-1" });
  const dialog = page.getByRole("dialog", {
    name: "Download complete",
    exact: true,
  });
  await page.evaluate(() => {
    (window as any).fileMissing = true;
  });
  await dialog.getByRole("button", { name: "Open file", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "no longer at its saved location",
  );
  expect(
    await page.evaluate(
      () =>
        (window as any).controlCalls.filter(
          (c: any) => c.command === "acknowledge_completion",
        ).length,
    ),
  ).toBe(0);
  await expect(dialog).toBeVisible();
});

test("Persian download dialogs and queue management fit narrow windows and retain keyboard focus", async ({
  page,
}) => {
  await start(page);
  await queue(page, "پژوهش و پروژه‌های شخصی");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fa");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await command(page, "test_job_state", { id: "test-3", status: "completed" });
  await expect(
    page
      .locator(".status-completed")
      .filter({ hasText: "A-very-long-file-name" }),
  ).toHaveCount(1);
  for (const viewport of [
    { width: 820, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    const opener = page
      .locator(".file-cell")
      .filter({ hasText: "A-very-long-file-name" });
    await opener.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await dialog.getByRole("progressbar").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${screenshots}/transfer-persian-${viewport.width}.png`,
    });
    const close = dialog.locator(".modal-header button");
    await close.focus();
    await page.keyboard.press("Shift+Tab");
    expect(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }
  await command(page, "test_complete", { id: "test-3" });
  const completed = page.getByRole("dialog", {
    name: "دانلود تکمیل شد",
    exact: true,
  });
  await expect(completed).toBeVisible();
  const safeClose = completed.locator(".modal-footer button");
  await expect(safeClose).toBeFocused();
  await completed.getByRole("checkbox").check();
  await expect(completed.getByRole("checkbox")).toBeFocused();
  expect(
    await completed.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.screenshot({ path: `${screenshots}/completion-persian-390.png` });
  await page.keyboard.press("Escape");
  await expect(completed).toHaveCount(0);
  await page.getByRole("button", { name: "مدیریت صف‌ها", exact: true }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: `${screenshots}/queues-persian-390.png` });
  await page.getByRole("button", { name: "تنظیمات", exact: true }).click();
  await page.screenshot({
    path: `${screenshots}/settings-persian-390.png`,
    fullPage: true,
  });
});
