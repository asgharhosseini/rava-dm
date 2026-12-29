import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const screenshotDir = "docs/qa";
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
      const invoke = async (command: string, args: Record<string, unknown>) => {
        if (command === "snapshot") {
          if (firstSnapshot && delay) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            firstSnapshot = false;
          }
          if (unavailable) throw "Engine unavailable (test fixture)";
          return { downloads, settings, version: "0.1.0" };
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
          const item = {
            ...baseline,
            ...request,
            id: `test-${downloads.length + 1}`,
            status: request.paused ? "paused" : "queued",
            category: "Other",
            filename:
              request.filename ||
              new URL(String(request.url)).pathname.slice(1),
            downloaded: 0,
            speed: 0,
          };
          downloads.unshift(item);
          return item;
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
  await page.getByRole("button", { name: "Add to downloads" }).click();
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
  await page.getByRole("button", { name: "Add to downloads" }).click();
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
  await page.getByRole("button", { name: "دانلود جدید", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const closeButton = page.getByRole("button", { name: "بستن", exact: true });
  await closeButton.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "افزودن به دانلودها" }),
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
