import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const screenshotDir = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa";
async function mockEngine(page: Page, populated = true, delay = 0) {
  await page.addInitScript(
    ({ populated, delay }) => {
      const settings = {
        download_dir: "C:\\Downloads\\Rava",
        max_downloads: 3,
        connections: 8,
        speed_limit_kib: 0,
        proxy: null,
        categorize: true,
        theme: "light",
        language: "en",
        last_download_dir: null as string | null,
        last_queue: "Main queue",
        saved_queues: ["Main queue"],
        downloads_paused: false,
        paused_queues: [] as string[],
      };
      const baseline = {
        directory: "C:\\Downloads\\Rava",
        queue: "Main queue",
        created_at: 1798416000,
        start_at: null,
        total: 1024 * 1024 * 120,
        downloaded: 1024 * 1024 * 40,
        speed: 1024 * 1024 * 2,
        connections: 4,
        resumable: true,
        etag: '"fixture"',
        last_modified: null,
        segments: [],
        error: null,
        sha256: null,
        expected_sha256: null,
        referer: null,
        user_agent: null,
      };
      const downloads: Record<string, unknown>[] = populated
        ? [
            {
              ...baseline,
              id: "test-1",
              filename: "Design-resources.zip",
              url: "https://example.com/resources.zip",
              category: "Archives",
              status: "downloading",
            },
            {
              ...baseline,
              id: "test-2",
              filename: "Project-reference.pdf",
              url: "https://example.org/reference.pdf",
              category: "Documents",
              status: "completed",
              downloaded: baseline.total,
              speed: 0,
              sha256: "a".repeat(64),
            },
            {
              ...baseline,
              id: "test-3",
              filename:
                "A-very-long-file-name-that-should-never-break-the-layout.mp4",
              url: "https://media.example.com/clip.mp4",
              category: "Video",
              status: "paused",
              speed: 0,
            },
          ]
        : [];
      let unavailable = false;
      let firstSnapshot = true;
      const pending: Record<string, unknown>[] = [];
      let nextIntake = 0;
      (window as any).controlCalls = [];
      const invoke = async (command: string, args: Record<string, unknown>) => {
        if (
          ["control_queue", "retry_failed", "clear_completed"].includes(command)
        )
          (window as any).controlCalls.push({ command, args });
        if (command === "snapshot") {
          if (firstSnapshot && delay) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            firstSnapshot = false;
          }
          if (unavailable) throw "Engine unavailable (test fixture)";
          return { downloads, settings, pending, version: "0.6.0" };
        }
        if (command === "save_settings") {
          Object.assign(settings, args.settings);
          return;
        }
        if (command === "check_update")
          return {
            version: "0.2.1",
            currentVersion: "0.2.0",
            notes:
              "Signed application update (UI fixture)\nDownload checkpoint preservation.",
          };
        if (command === "add_download") {
          const request = args.request as Record<string, unknown>;
          if (String(request.url).includes("duplicate"))
            throw "This URL is already in your downloads";
          const entry = {
            id: "pending-" + ++nextIntake,
            request,
            state: "awaiting",
            capture: false,
            expires_at: Math.floor(Date.now() / 1000) + 86400,
            created_at: Math.floor(Date.now() / 1000),
          };
          pending.push(entry);
          return entry;
        }
        if (command === "preview_download") {
          const request = args.request as Record<string, unknown>;
          return {
            filename:
              request.filename ||
              new URL(String(request.url)).pathname.split("/").pop(),
            directory:
              request.directory ||
              settings.last_download_dir ||
              settings.download_dir,
            size: 1024 * 1024,
            mime: "application/octet-stream",
            final_url: request.url,
            category: "Other",
            warning: null,
          };
        }
        if (command === "check_destination") {
          if (String(args.directory).includes("unwritable"))
            throw "Cannot write to the selected folder";
          return {
            path: String(args.directory) + "/" + String(args.filename),
            available: 12 * 1024 ** 3,
            exists: args.filename === "exists.bin",
          };
        }
        if (command === "decline_intake") {
          const index = pending.findIndex((p) => p.id === args.id);
          if (index >= 0) pending.splice(index, 1);
          return { state: "declined" };
        }
        if (command === "confirm_intake") {
          const request = args.request as Record<string, unknown>;
          const index = pending.findIndex((p) => p.id === args.id);
          if (index < 0) throw "Request not found";
          pending.splice(index, 1);
          if (args.remember)
            settings.last_download_dir = String(request.directory);
          settings.last_queue = String(request.queue);
          if (!settings.saved_queues.includes(String(request.queue)))
            settings.saved_queues.push(String(request.queue));
          const item = {
            ...baseline,
            ...request,
            id: `test-${downloads.length + 1}`,
            status: request.paused
              ? "paused"
              : request.start_at
                ? "scheduled"
                : "queued",
            category: "Other",
            filename:
              request.filename ||
              new URL(String(request.url)).pathname.slice(1),
            downloaded: 0,
            speed: 0,
          };
          downloads.unshift(item);
          return { state: "activated", download_id: item.id };
        }
        if (command === "control_download") {
          const item = downloads.find((d) => d.id === args.id);
          if (args.action === "remove") {
            const index = downloads.indexOf(item!);
            if (index >= 0) downloads.splice(index, 1);
          } else if (item)
            item.status = args.action === "pause" ? "paused" : "queued";
          return;
        }
        if (command === "control_queue") {
          const paused = args.paused === true;
          if (args.queue === null) {
            settings.downloads_paused = paused;
            if (!paused) settings.paused_queues = [];
          } else {
            settings.paused_queues = settings.paused_queues.filter(
              (q) => q !== args.queue,
            );
            if (paused) settings.paused_queues.push(String(args.queue));
          }
          for (const job of downloads.filter(
            (j) => args.queue === null || j.queue === args.queue,
          )) {
            if (paused && job.status === "downloading") job.status = "paused";
            if (!paused && job.status === "paused") job.status = "queued";
          }
          return;
        }
        if (command === "clear_completed") {
          const ids = args.ids as string[];
          for (let i = downloads.length - 1; i >= 0; i--)
            if (
              downloads[i].status === "completed" &&
              ids.includes(String(downloads[i].id))
            )
              downloads.splice(i, 1);
          return ids.length;
        }
        if (command === "retry_failed") {
          for (const job of downloads.filter(
            (j) =>
              j.status === "failed" &&
              (args.queue === null || j.queue === args.queue),
          )) {
            job.status = "queued";
            job.error = null;
          }
          return 1;
        }
        if (command === "test_job_state") {
          const job = downloads.find((j) => j.id === args.id);
          if (job) job.status = args.status;
        }
        if (command === "test_offline") unavailable = true;
        return;
      };
      Object.defineProperty(window, "__TAURI_INTERNALS__", {
        value: { invoke },
        configurable: true,
      });
    },
    { populated, delay },
  );
}

test.beforeAll(async () => {
  await mkdir(screenshotDir, { recursive: true });
});

test("loading shows a stable connection state and recovers to empty", async ({
  page,
}) => {
  await mockEngine(page, false, 1500);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator('.empty-state[aria-busy="true"]')).toBeVisible();
  await page.screenshot({
    path: `${screenshotDir}/loading-fixture-1365.png`,
    fullPage: true,
  });
  await expect(
    page.getByText("Engine connected", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your next download starts here." }),
  ).toBeVisible();
});

async function checkContrast(page: Page) {
  const failures = await page.evaluate(() => {
    function luminance(value: string) {
      const rgb = value
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number)
        .map((c) => {
          const n = c / 255;
          return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        });
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    }
    const pairs = [
      [".file-description strong", ".download-panel"],
      [".file-description > span", ".download-panel"],
      [".stat-label", ".stats-strip"],
      [".status-label", ".download-panel"],
      [".engine-indicator", ".topbar"],
      [".nav-item:not(.selected)", ".sidebar"],
      [".nav-label", ".sidebar"],
      [".page-subtitle", "body"],
    ];
    const failures: string[] = [];
    for (const [selector, surface] of pairs) {
      const background = luminance(
        getComputedStyle(document.querySelector(surface)!).backgroundColor,
      );
      for (const element of document.querySelectorAll(selector)) {
        if (!(element as HTMLElement).getClientRects().length) continue;
        const foreground = luminance(getComputedStyle(element).color);
        const ratio =
          (Math.max(foreground, background) + 0.05) /
          (Math.min(foreground, background) + 0.05);
        if (ratio < 4.5) failures.push(`${selector}: ${ratio.toFixed(2)}`);
      }
    }
    return failures;
  });
  expect(failures).toEqual([]);
}

test("browser preview is honest, modal is keyboard accessible, and desktop is required", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByText("Browser preview", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pause all", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("heading", { name: "Your next download starts here." }),
  ).toBeVisible();
  await page.screenshot({
    path: `${screenshotDir}/preview-empty-1365.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "New download", exact: true }).click();
  await page
    .getByLabel("Download links", { exact: true })
    .fill("https://example.com/file.zip");
  await page.getByRole("button", { name: "Review download" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This action is available in the Rava desktop app.",
  );
  await page.screenshot({ path: `${screenshotDir}/preview-permission.png` });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "New download", exact: true }),
  ).toBeFocused();
});

test("native UI actions, category search, details, and partial intake", async ({
  page,
}) => {
  await mockEngine(page);
  await page.goto("/");
  await expect(
    page.getByText("Engine connected", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Design-resources.zip", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: `${screenshotDir}/workspace-fixture-1365.png`,
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Pause: Design-resources.zip", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Resume: Design-resources.zip",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("Search downloads…").fill("reference");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear search" }).click();
  await page
    .getByRole("button", { name: /Project-reference.pdf/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText("a".repeat(64), { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New download", exact: true }).click();
  await page
    .getByLabel("Download links", { exact: true })
    .fill("https://example.com/new.bin\nhttps://example.com/duplicate.bin");
  await page.getByRole("button", { name: "Review download" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Some links could not be added",
  );
  await expect(page.getByLabel("Download links", { exact: true })).toHaveValue(
    "https://example.com/duplicate.bin",
  );
  await page.screenshot({
    path: `${screenshotDir}/partial-intake-fixture.png`,
  });
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("heading", { name: "Review download", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Remove from history: Project-reference.pdf",
      exact: true,
    })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove from history" })
    .click();
  await expect(
    page.getByText("Project-reference.pdf", { exact: true }),
  ).toHaveCount(0);
});

test("Persian, theme preferences, narrow layouts, and long filenames", async ({
  page,
}) => {
  await mockEngine(page);
  await page.goto("/");
  await expect(
    page.getByText("Engine connected", { exact: true }),
  ).toBeVisible();
  await checkContrast(page);
  await page.setViewportSize({ width: 820, height: 720 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: `${screenshotDir}/workspace-fixture-820.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fa");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await checkContrast(page);
  await page.screenshot({
    path: `${screenshotDir}/persian-dark-fixture-820.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: `${screenshotDir}/persian-dark-fixture-390.png`,
    fullPage: true,
  });
  await page
    .getByLabel("انتخاب صف", { exact: true })
    .selectOption("Main queue");
  await page.getByRole("button", { name: "توقف صف", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "ادامهٔ صف", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `${screenshotDir}/compact-queue-held-390.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "دانلود جدید", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const closeButton = page.getByRole("button", { name: "بستن", exact: true });
  await closeButton.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "پیش‌نمایش دانلود" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Escape");
});

test("offline retains available downloads and offers recovery", async ({
  page,
}) => {
  await mockEngine(page);
  await page.goto("/");
  await expect(
    page.getByText("Engine connected", { exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string) => Promise<void> };
      }
    ).__TAURI_INTERNALS__.invoke("test_offline");
  });
  await expect(page.getByRole("alert")).toContainText(
    "Cannot reach the download engine",
  );
  await expect(
    page.getByText("Design-resources.zip", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: `${screenshotDir}/engine-error-fixture.png`,
    fullPage: true,
  });
});

test("update dialog and themed workspace scrollbars", async ({ page }) => {
  await mockEngine(page);
  await page.setViewportSize({ width: 820, height: 720 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Check for updates", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("0.2.0 → 0.2.1");
  await expect(page.getByRole("dialog")).toContainText(
    "Download checkpoint preservation",
  );
  await page.screenshot({
    path: `${screenshotDir}/update-dialog-fixture.png`,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Later", exact: true }).click();
  for (const [theme, direction] of [
    ["light", "ltr"],
    ["dark", "rtl"],
    ["system", "rtl"],
  ]) {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate(
      ({ theme, direction }) => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.dir = direction;
      },
      { theme, direction },
    );
    const scroll = page.locator(".sidebar-content");
    await expect(scroll).toHaveCSS("scrollbar-width", "thin");
    const state = await scroll.evaluate((el) => {
      const style = getComputedStyle(el);
      el.scrollTop = el.scrollHeight;
      return {
        gutter: style.scrollbarGutter,
        color: style.scrollbarColor,
        scrollable: el.scrollHeight > el.clientHeight,
        width: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    expect(state.gutter).toContain("stable");
    expect(state.color).not.toBe("auto");
    expect(state.scrollable).toBe(true);
    expect(state.width).toBe(true);
    await page.screenshot({
      path: `${screenshotDir}/scrollbar-${theme}-${direction}.png`,
    });
  }
});

test("download review gates transfers and remembers exact folder and queue", async ({
  page,
}) => {
  await mockEngine(page, false);
  await page.goto("/");
  await page.getByRole("button", { name: "New download", exact: true }).click();
  await page
    .getByLabel("Download links", { exact: true })
    .fill("https://example.com/lesson.zip");
  await page
    .getByRole("button", { name: "Review download", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review download", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".download-row")).toHaveCount(0);
  await page.getByLabel("File name", { exact: true }).fill("lesson-final.zip");
  await page
    .getByLabel("Save to", { exact: true })
    .fill("C:\\Downloads\\Lessons");
  await page
    .getByLabel("Remember this exact folder for next downloads")
    .check();
  await page.getByLabel("Choose or create a queue").fill("Learning");
  await page.getByLabel("After confirmation").selectOption("queue");
  await page.locator("details.advanced > summary").click();
  await page.getByLabel("Connections", { exact: true }).fill("2");
  await page
    .getByLabel("Speed limit (KiB/s) · 0 = unlimited", { exact: true })
    .fill("256");
  await expect(page.locator(".preview-path")).toContainText("lesson-final.zip");
  await page.screenshot({
    path: `${screenshotDir}/download-review-light.png`,
    animations: "disabled",
  });
  await page
    .getByRole("button", { name: "Confirm download", exact: true })
    .click();
  await expect(
    page.getByText("lesson-final.zip", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Resume: lesson-final.zip", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New download", exact: true }).click();
  await page
    .getByLabel("Download links", { exact: true })
    .fill("https://example.com/second.zip");
  await page
    .getByRole("button", { name: "Review download", exact: true })
    .click();
  await expect(page.getByLabel("Save to", { exact: true })).toHaveValue(
    "C:\\Downloads\\Lessons",
  );
  await expect(page.getByLabel("Choose or create a queue")).toHaveValue(
    "Learning",
  );
  await page.getByLabel("File name", { exact: true }).fill("exists.bin");
  await expect(
    page.getByRole("button", { name: "Confirm download", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".download-row")).toHaveCount(1);
});

test("Persian review supports scheduling, validation and keyboard cancellation", async ({
  page,
}) => {
  await mockEngine(page, false);
  await page.setViewportSize({ width: 820, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fa");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("button", { name: "Rava", exact: true }).click();
  await page.getByRole("button", { name: "دانلود جدید", exact: true }).click();
  await page.locator("#urls").fill("https://example.com/reference.pdf");
  await page
    .getByRole("button", { name: "پیش‌نمایش دانلود", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "پیش‌نمایش و تنظیمات دانلود" }),
  ).toBeVisible();
  await page.getByLabel("پس از تأیید").selectOption("schedule");
  await page.locator("#preview-time").fill("2020-01-01T10:00");
  await page.getByRole("button", { name: "تأیید دانلود", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("آینده");
  await page
    .locator("#preview-time")
    .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  await page.screenshot({
    path: `${screenshotDir}/download-review-persian.png`,
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".download-row")).toHaveCount(0);
});

test("Chrome setup requires consent and explains the final browser step", async ({
  page,
}) => {
  await mockEngine(page, false);
  await page.addInitScript(() => {
    const w = window as any;
    const original = w.__TAURI_INTERNALS__.invoke;
    w.setupCalls = [];
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command.startsWith("extension_setup_"))
        w.setupCalls.push({ command, args });
      if (command === "extension_setup_status")
        return { should_prompt: true, chrome_available: true };
      if (command === "extension_setup_prepare")
        return "C:\\Rava\\Extensions\\Chrome";
      if (
        command === "extension_setup_dismiss" ||
        command === "extension_setup_open"
      )
        return;
      return original(command, args);
    };
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", {
    name: "Install Rava Connect for Chrome?",
  });
  await dialog.waitFor();
  expect(
    await page.evaluate(() =>
      (window as any).setupCalls.some(
        (c: any) => c.command === "extension_setup_prepare",
      ),
    ),
  ).toBe(false);
  await dialog.getByRole("button", { name: "Later", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const calls = await page.evaluate(() => (window as any).setupCalls);
  expect(
    calls.some(
      (c: any) =>
        c.command === "extension_setup_dismiss" && c.args.decision === "later",
    ),
  ).toBe(true);
  expect(calls.some((c: any) => c.command === "extension_setup_prepare")).toBe(
    false,
  );
  await page
    .getByRole("button", { name: "Browser extension", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Set up Chrome extension", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Don't ask again", exact: true })
    .click();
  expect(
    await page.evaluate(() =>
      (window as any).setupCalls.some(
        (c: any) =>
          c.command === "extension_setup_dismiss" &&
          c.args.decision === "never",
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      (window as any).setupCalls.some(
        (c: any) => c.command === "extension_setup_prepare",
      ),
    ),
  ).toBe(false);
  await page
    .getByRole("button", { name: "Set up Chrome extension", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Yes, prepare installation", exact: true })
    .click();
  await expect(dialog.getByLabel("Extension folder")).toHaveValue(
    "C:\\Rava\\Extensions\\Chrome",
  );
  await expect(dialog).toContainText("Load unpacked");
  expect(
    await page.evaluate(() =>
      (window as any).setupCalls.some(
        (c: any) =>
          c.command === "extension_setup_prepare" && c.args.consent === true,
      ),
    ),
  ).toBe(true);
  await page.screenshot({ path: `${screenshotDir}/chrome-setup-guide.png` });
});

test("compact rows, global controls ignore search, queue hold and retry remain explicit", async ({
  page,
}) => {
  await mockEngine(page);
  await page.goto("/");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  const row = await page.locator("tbody tr").first().boundingBox();
  expect(row!.height).toBeLessThanOrEqual(64);
  await page.getByLabel("Search downloads…").fill("reference");
  await page.getByRole("button", { name: "Pause all", exact: true }).click();
  await expect(
    page
      .getByText("All downloads are paused. New downloads will wait too.", {
        exact: true,
      })
      .first(),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1)),
  ).toEqual({ command: "control_queue", args: { queue: null, paused: true } });
  await page.getByRole("button", { name: "Resume all", exact: true }).click();
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.getByRole("button", { name: "Main queue", exact: true }).click();
  await page.getByRole("button", { name: "Pause queue", exact: true }).click();
  await expect(
    page
      .getByText("This queue is paused. New downloads in it will wait too.", {
        exact: true,
      })
      .first(),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1)),
  ).toEqual({
    command: "control_queue",
    args: { queue: "Main queue", paused: true },
  });
  await page.screenshot({
    path: `${screenshotDir}/compact-queue-held-1365.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Resume queue", exact: true }).click();
  await page.evaluate(() =>
    (window as any).__TAURI_INTERNALS__.invoke("test_job_state", {
      id: "test-1",
      status: "failed",
    }),
  );
  await page.getByRole("button", { name: "Retry failed", exact: true }).click();
  await expect(page.locator(".status-failed")).toHaveCount(0);
  await page.getByLabel("Sort downloads").selectOption("name");
  await expect(page.locator(".file-description strong").first()).toContainText(
    "A-very-long",
  );
  await page.screenshot({
    path: `${screenshotDir}/compact-controls-1365.png`,
    fullPage: true,
  });
});

test("completed cleanup confirms a fixed list and preserves later completions", async ({
  page,
}) => {
  await mockEngine(page);
  await page.goto("/");
  const clear = page.getByRole("button", { name: /^Clear completed/ });
  await clear.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Downloaded files stay on disk");
  await expect(dialog).toContainText("1 downloads");
  await dialog.evaluate((el) =>
    Promise.all(
      el.getAnimations().map((animation) => animation.finished.catch(() => {})),
    ),
  );
  await page.screenshot({ path: `${screenshotDir}/compact-clear-confirm.png` });
  await expect(
    dialog.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(clear).toBeFocused();
  await clear.click();
  await page.evaluate(() =>
    (window as any).__TAURI_INTERNALS__.invoke("test_job_state", {
      id: "test-3",
      status: "completed",
    }),
  );
  await dialog
    .getByRole("button", { name: "Clear completed", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  expect(
    await page.evaluate(() => (window as any).controlCalls.at(-1)),
  ).toEqual({ command: "clear_completed", args: { ids: ["test-2"] } });
  await expect(
    page.locator(".file-description strong").filter({ hasText: "A-very-long" }),
  ).toBeVisible();
});
