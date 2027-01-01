import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { mockEngine } from "./helpers";
const output = process.env.RAVA_QA_OUTPUT_DIR || "docs/qa/settings-tabs";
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
async function open(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
}
async function tab(page: Page, name: string) {
  await page.getByRole("tab", { name, exact: true }).click();
}

test("all preferences share a retained draft while queue and browser forms work inside their tabs", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await open(page);
  await expect(page.getByRole("tab")).toHaveCount(5);
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await page.getByLabel("Connections per download", { exact: true }).fill("3");
  await page
    .getByLabel("File naming", { exact: true })
    .selectOption("page_title");
  await tab(page, "Queues");
  await page.getByLabel("Queue name", { exact: true }).fill("Research");
  await page.getByRole("button", { name: "Create queue", exact: true }).click();
  await expect(
    page.locator(".queue-description strong").filter({ hasText: /^Research$/ }),
  ).toBeVisible();
  await page
    .getByLabel("Use the last selected queue for new downloads", {
      exact: true,
    })
    .uncheck();
  await page
    .getByLabel("Default queue for new downloads", { exact: true })
    .selectOption("Research");
  await page
    .getByLabel("Queue name", { exact: true })
    .fill("Unfinished queue draft");
  await tab(page, "Browser");
  await page
    .getByRole("combobox", { name: "Browser", exact: true })
    .selectOption("firefox");
  await tab(page, "After completion");
  await page
    .getByLabel("After this download completes", { exact: true })
    .selectOption("quit");
  await page
    .getByLabel("Cancellation countdown (seconds)", { exact: true })
    .fill("120");
  await tab(page, "Appearance");
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await tab(page, "Queues");
  await expect(page.getByLabel("Queue name", { exact: true })).toHaveValue(
    "Unfinished queue draft",
  );
  await tab(page, "Browser");
  await expect(
    page.getByRole("combobox", { name: "Browser", exact: true }),
  ).toHaveValue("firefox");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("No unsaved application preferences", { exact: true }),
  ).toBeVisible();
  const snapshot = await invoke(page, "snapshot");
  expect(snapshot.settings.connections).toBe(3);
  expect(snapshot.settings.naming_mode).toBe("page_title");
  expect(snapshot.settings.default_queue).toBe("Research");
  expect(snapshot.settings.saved_queues).toContain("Research");
  expect(snapshot.settings.download_end_action).toBe("quit");
  expect(snapshot.settings.end_action_delay).toBe(120);
  expect(snapshot.settings.theme).toBe("dark");
  expect(
    await page.evaluate(() => document.querySelectorAll("form form").length),
  ).toBe(0);
});

test("independent forms ignore unrelated invalid drafts and Save reveals the invalid tab without losing input", async ({
  page,
}) => {
  await mockEngine(page, false, 0, false);
  await open(page);
  await page.getByLabel("Simultaneous downloads", { exact: true }).fill("0");
  await tab(page, "Browser");
  await page
    .getByRole("combobox", { name: "Browser", exact: true })
    .selectOption("firefox");
  await page
    .getByRole("button", { name: "Connect browser", exact: true })
    .click();
  await expect(
    page.getByText(
      "Browser host registered. Check the connection in Rava Connect.",
      { exact: true },
    ),
  ).toBeVisible();
  await tab(page, "Queues");
  await page.getByLabel("Queue name", { exact: true }).fill("Work");
  await page.getByRole("button", { name: "Create queue", exact: true }).click();
  await expect(
    page.locator(".queue-description strong").filter({ hasText: /^Work$/ }),
  ).toBeVisible();
  await tab(page, "Browser");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Downloads", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByLabel("Simultaneous downloads", { exact: true }),
  ).toBeFocused();
  await page.getByLabel("Simultaneous downloads", { exact: true }).fill("2");
  await tab(page, "After completion");
  await page
    .getByLabel("Cancellation countdown (seconds)", { exact: true })
    .fill("0");
  await tab(page, "Browser");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "After completion", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByLabel("Cancellation countdown (seconds)", { exact: true }),
  ).toBeFocused();
  await page
    .getByLabel("Cancellation countdown (seconds)", { exact: true })
    .fill("90");
  await page.evaluate(() => {
    (window as any).failPreferencesSave = true;
  });
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Preferences could not be saved",
  );
  await expect(
    page.getByLabel("Cancellation countdown (seconds)", { exact: true }),
  ).toHaveValue("90");
  await page.evaluate(() => {
    (window as any).failPreferencesSave = false;
  });
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await invoke(page, "snapshot")).settings.end_action_delay).toBe(90);
});

test("compact desktop settings keep the footer visible and tabs support keyboard navigation", async ({
  page,
}) => {
  await mockEngine(page, true, 0, false);
  await open(page);
  await expect(
    page.getByRole("tab", { name: "Downloads", exact: true }),
  ).toHaveAttribute("aria-controls", "preferences-panel-downloads");
  await page.getByRole("tab", { name: "Downloads", exact: true }).focus();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("tab", { name: "Appearance", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "After completion", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Home");
  await expect(
    page.getByRole("tab", { name: "Downloads", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".preferences-footer")).toBeInViewport();
  await page.screenshot({ path: output + "/settings-downloads-1365.png" });
  await tab(page, "Browser");
  await page.screenshot({ path: output + "/settings-browser-1365.png" });
  await tab(page, "After completion");
  await page.screenshot({ path: output + "/settings-completion-1365.png" });
});

test("Persian tabs, long queues and scrolling fit 820 and 390 with reversed arrows and a persistent footer", async ({
  page,
}) => {
  const queue = "پژوهش و پروژه‌های شخصی با نام طولانی";
  await mockEngine(page, true, 0, false, {
    language: "fa",
    theme: "dark",
    saved_queues: ["Main queue", queue],
  });
  await page.goto("/");
  await page.getByRole("button", { name: "تنظیمات", exact: true }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const viewport of [
    { width: 820, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const [name, label] of [
      ["دانلود", "downloads"],
      ["صف‌ها", "queues"],
      ["مرورگر", "browser"],
      ["رفتار پس از تکمیل", "completion"],
      ["ظاهر", "appearance"],
    ]) {
      await tab(page, name);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(page.locator(".preferences-footer")).toBeInViewport();
      await page.screenshot({
        path:
          output + "/settings-" + label + "-persian-" + viewport.width + ".png",
      });
    }
  }
  await tab(page, "دانلود");
  await page.getByRole("tab", { name: "دانلود", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "صف‌ها", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "دانلود", exact: true }),
  ).toBeFocused();
  await page.getByLabel("اتصال برای هر دانلود", { exact: true }).fill("4");
  await tab(page, "صف‌ها");
  await invoke(page, "test_offline");
  await expect(
    page.getByRole("button", { name: "آغاز صف انتخاب‌شده", exact: true }),
  ).toBeDisabled();
  await tab(page, "دانلود");
  await expect(
    page.getByLabel("اتصال برای هر دانلود", { exact: true }),
  ).toHaveValue("4");
});

test("Chrome setup returns to the same preference draft and browser preview keeps the permission boundary", async ({
  page,
}) => {
  await mockEngine(page, false, 0, false);
  await open(page);
  await page.getByLabel("Connections per download", { exact: true }).fill("5");
  await tab(page, "Browser");
  await page
    .getByRole("button", { name: "Set up Chrome extension", exact: true })
    .click();
  const setup = page.getByRole("dialog", {
    name: "Install Rava Connect for Chrome?",
    exact: true,
  });
  await expect(setup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(setup).toHaveCount(0);
  await tab(page, "Downloads");
  await expect(
    page.getByLabel("Connections per download", { exact: true }),
  ).toHaveValue("5");
});

test("browser-only preferences show the desktop boundary without changing settings", async ({
  page,
}) => {
  await open(page);
  await page
    .getByLabel("File naming", { exact: true })
    .selectOption("original");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator(".preferences-footer [role=alert]")).toContainText(
    "desktop",
  );
  await page.screenshot({ path: output + "/settings-permission-1365.png" });
});

test("loading preferences keeps the tab structure and selected panel while defaults arrive", async ({
  page,
}) => {
  await mockEngine(page, false, 1500, false);
  await open(page);
  await expect(page.locator(".engine-indicator")).toContainText("Connecting");
  await tab(page, "Browser");
  await expect(
    page.getByRole("tab", { name: "Browser", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".engine-indicator")).toContainText(
    "Engine connected",
  );
  await expect(
    page.getByRole("tabpanel", { name: "Browser", exact: true }),
  ).toBeVisible();
  await tab(page, "Downloads");
  await expect(page.getByLabel("Save to", { exact: true })).toHaveValue(
    "C:\\Downloads\\Rava",
  );
  await expect(
    page.getByRole("button", { name: "Save changes", exact: true }),
  ).toBeDisabled();
});
