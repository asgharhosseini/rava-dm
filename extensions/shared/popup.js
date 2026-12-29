import { parseSites } from "./capture.js";
const browserApi = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const report = (text, error = false) => {
  $("message").textContent = text;
  $("message").className = error ? "error" : "";
};
async function request(message) {
  const result = await browserApi.runtime.sendMessage(message);
  if (!result?.ok)
    throw new Error(result?.error || "Could not contact the Rava extension.");
  return result;
}
async function busy(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    report(String(error.message || error), true);
  } finally {
    button.disabled = false;
  }
}
$("ping").addEventListener("click", () =>
  busy($("ping"), async () => {
    const result = await request({ type: "ping" });
    $("status").textContent = `Connected · ${result.version}`;
    report(
      "Native host connected. New requests are reviewed in the desktop app before downloading.",
    );
  }),
);
$("add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const button = $("add-form").querySelector("button");
  void busy(button, async () => {
    const result = await request({ type: "add", url: $("url").value.trim() });
    report(`Waiting for your confirmation in Rava: ${result.filename}`);
    $("url").value = "";
  });
});
const state = await browserApi.storage.local.get(["capture", "lastResult"]);
const preferences = await browserApi.storage.local.get([
  "videoButtons",
  "excludedSites",
]);
$("video-buttons").checked = preferences.videoButtons !== false;
$("excluded-sites").value = (preferences.excludedSites || []).join("\n");
$("video-buttons").addEventListener("change", async () => {
  await browserApi.storage.local.set({
    videoButtons: $("video-buttons").checked,
  });
  report("Saved. Reload web pages to apply video button preferences.");
});
$("save-sites").addEventListener("click", () =>
  busy($("save-sites"), async () => {
    await browserApi.storage.local.set({
      excludedSites: parseSites($("excluded-sites").value),
    });
    report("Exclusions saved. Reload web pages to apply.");
  }),
);
$("capture").checked = state.capture === true;
if (state.lastResult) report(state.lastResult);
$("capture").addEventListener("change", () =>
  browserApi.storage.local.set({ capture: $("capture").checked }),
);
function renderLinks(links) {
  $("links").replaceChildren();
  for (const url of links) {
    const label = document.createElement("label");
    label.className = "link-row";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = url;
    const text = document.createElement("span");
    text.textContent = url;
    text.title = url;
    label.append(checkbox, text);
    $("links").append(label);
  }
  $("send-selected").hidden = links.length === 0;
  $("selection-actions").hidden = links.length === 0;
}
renderLinks(
  (await browserApi.storage.session.get("discoveredLinks")).discoveredLinks ||
    [],
);
$("discover").addEventListener("click", () =>
  busy($("discover"), async () => {
    const result = await request({ type: "discover" });
    renderLinks(result.links);
    report(
      `${result.links.length} links found. Choose the files you want to send.`,
    );
  }),
);
$("select-all").addEventListener("click", () => {
  for (const box of $("links").querySelectorAll("input")) box.checked = true;
});
$("select-none").addEventListener("click", () => {
  for (const box of $("links").querySelectorAll("input")) box.checked = false;
});
$("send-selected").addEventListener("click", () =>
  busy($("send-selected"), async () => {
    const boxes = [...$("links").querySelectorAll("input:checked")];
    if (!boxes.length) {
      report("Select at least one link.");
      return;
    }
    let accepted = 0;
    const failures = [];
    for (const box of boxes) {
      try {
        await request({ type: "add", url: box.value });
        box.closest("label").remove();
        accepted++;
      } catch (error) {
        failures.push(String(error.message || error));
      }
    }
    const remaining = [...$("links").querySelectorAll("input")].map(
      (box) => box.value,
    );
    await browserApi.storage.session.set({ discoveredLinks: remaining });
    report(
      `${accepted} request(s) sent to Rava for review.${failures.length ? ` ${failures.length} failed: ${[...new Set(failures)].join("; ")}` : ""}`,
      failures.length > 0,
    );
    if (!remaining.length) renderLinks([]);
  }),
);

// An extension update invalidates scripts in open SPA tabs. Rebind the UI
// without navigation or fetching media when the toolbar panel is opened.
void request({ type: "reattach-videos" }).catch(() => {});
