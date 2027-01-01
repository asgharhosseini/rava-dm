import type { Page } from "@playwright/test";

export async function mockEngine(
  page: Page,
  populated = true,
  delay = 0,
  updates = true,
  preferences: Record<string, unknown> = {},
) {
  await page.addInitScript(
    ({ populated, delay, updates, preferences }) => {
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
        show_completion_dialogs: true,
        default_queue: "Main queue",
        remember_last_queue: true,
        naming_mode: "smart",
        progress_auto_open: true,
        progress_always_on_top: false,
        queue_options: {} as Record<string, any>,
        download_end_action: "none",
        end_action_delay: 60,
      };
      Object.assign(settings, preferences);
      const defaults = JSON.parse(JSON.stringify(settings));
      const completions: string[] = [];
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
              pause_reason: "manual",
              speed: 0,
            },
          ]
        : [];
      let unavailable = false;
      let firstSnapshot = true;
      let endNotice: any = null;
      const pending: Record<string, unknown>[] = [];
      let nextIntake = 0;
      (window as any).controlCalls = [];
      const invoke = async (command: string, args: Record<string, unknown>) => {
        if (
          [
            "control_queue",
            "save_queue_options",
            "start_queue",
            "open_progress_window",
            "close_progress_window",
            "set_progress_window_on_top",
            "add_download",
            "confirm_intake",
            "retry_failed",
            "clear_completed",
            "acknowledge_completion",
            "open_file",
            "open_folder",
            "open_with",
            "edit_queue",
            "move_downloads",
            "set_download_limits",
            "register_browser_host",
            "save_settings",
            "cancel_end_action",
            "set_download_end_action",
          ].includes(command)
        )
          (window as any).controlCalls.push({ command, args });
        if (command === "snapshot") {
          if (firstSnapshot && delay) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            firstSnapshot = false;
          }
          if (unavailable) throw "Engine unavailable (test fixture)";
          return {
            end_action: endNotice,
            downloads,
            settings,
            pending,
            completions,
            queues: [
              ...new Set([
                ...settings.saved_queues,
                ...downloads.map((j) => String(j.queue)),
              ]),
            ],
            version: "0.6.0",
          };
        }
        if (command === "save_settings") {
          if ((window as any).failPreferencesSave)
            throw "Preferences could not be saved (synthetic fixture)";
          const profiles = settings.queue_options;
          const catalog = settings.saved_queues,
            holds = settings.paused_queues,
            allHeld = settings.downloads_paused;
          Object.assign(settings, args.settings);
          settings.saved_queues = catalog;
          settings.paused_queues = holds;
          settings.downloads_paused = allHeld;
          settings.queue_options = profiles;
          if (!settings.saved_queues.includes(settings.default_queue))
            settings.default_queue = "Main queue";
          if (!settings.show_completion_dialogs) completions.length = 0;
          return;
        }
        if (command === "register_browser_host")
          return "Native host registered (synthetic fixture)";
        if (command === "default_settings")
          return JSON.parse(JSON.stringify(defaults));
        if (command === "reset_settings") {
          const profiles = settings.queue_options;
          const catalog = settings.saved_queues,
            holds = settings.paused_queues,
            all = settings.downloads_paused;
          Object.assign(settings, JSON.parse(JSON.stringify(defaults)));
          settings.saved_queues = catalog;
          settings.paused_queues = holds;
          settings.downloads_paused = all;
          settings.queue_options = profiles;
          return { ...settings };
        }
        if (command === "acknowledge_completion") {
          const index = completions.indexOf(String(args.id));
          if (index >= 0) completions.splice(index, 1);
          if (args.disable) {
            settings.show_completion_dialogs = false;
            completions.length = 0;
          }
          return;
        }
        if (command === "open_with") {
          if ((window as any).fileMissing)
            throw "The downloaded file is no longer at its saved location";
          return !(window as any).cancelOpenWith;
        }
        if (command === "open_file") {
          if ((window as any).fileMissing)
            throw "The downloaded file is no longer at its saved location";
          return;
        }
        if (command === "test_end_action") {
          endNotice = args.notice;
          return;
        }
        if (command === "cancel_end_action") {
          endNotice = null;
          return;
        }
        if (command === "set_download_end_action") {
          const job = downloads.find((j) => j.id === args.id);
          if (job) job.end_action = args.action;
          return;
        }
        if (command === "set_download_limits") {
          const job = downloads.find((j) => j.id === args.id);
          if (job) {
            job.connection_limit = args.connections;
            job.speed_limit_kib = args.speed;
          }
          return;
        }
        if (
          [
            "open_progress_window",
            "close_progress_window",
            "set_progress_window_on_top",
          ].includes(command)
        )
          return;
        if (command === "save_queue_options") {
          const options = args.options as any;
          if (
            options.max_downloads &&
            (options.max_downloads < 1 || options.max_downloads > 16)
          )
            throw "Invalid concurrency";
          settings.queue_options[String(args.queue)] = JSON.parse(
            JSON.stringify(options),
          );
          return;
        }
        if (command === "start_queue") {
          const name = String(args.queue);
          if (settings.downloads_paused) {
            for (const q of settings.saved_queues)
              if (q !== name && !settings.paused_queues.includes(q))
                settings.paused_queues.push(q);
            settings.downloads_paused = false;
          }
          settings.paused_queues = settings.paused_queues.filter(
            (q) => q !== name,
          );
          const profile = settings.queue_options[name];
          if (profile?.schedule) profile.schedule.enabled = false;
          for (const job of downloads)
            if (
              job.queue === name &&
              job.status === "paused" &&
              ["queue", "schedule"].includes(String(job.pause_reason))
            ) {
              job.status = "downloading";
              job.pause_reason = null;
            }
          return;
        }
        if (command === "move_downloads") {
          for (const job of downloads.filter((j) =>
            (args.ids as string[]).includes(String(j.id)),
          )) {
            job.queue = args.target;
            if (
              job.status === "downloading" &&
              (settings.downloads_paused ||
                settings.paused_queues.includes(String(args.target)))
            ) {
              job.status = "paused";
              job.pause_reason = "queue";
            }
          }
          return;
        }
        if (command === "edit_queue") {
          const edit = args.edit as any;
          const name = String(edit.name).trim();
          if (edit.kind === "create") {
            if (
              settings.saved_queues.some(
                (q) => q.toLowerCase() === name.toLowerCase(),
              )
            )
              throw "A queue with this name already exists";
            settings.saved_queues.push(name);
            return;
          }
          if (name === "Main queue") throw "The main queue cannot be changed";
          const target =
            edit.kind === "rename"
              ? String(edit.new_name).trim()
              : String(edit.target || "Main queue");
          if (
            edit.kind === "rename" &&
            settings.saved_queues.some(
              (q) => q !== name && q.toLowerCase() === target.toLowerCase(),
            )
          )
            throw "A queue with this name already exists";
          settings.saved_queues =
            edit.kind === "rename"
              ? settings.saved_queues.map((q) => (q === name ? target : q))
              : settings.saved_queues.filter((q) => q !== name);
          settings.paused_queues =
            edit.kind === "rename"
              ? settings.paused_queues.map((q) => (q === name ? target : q))
              : settings.paused_queues.filter((q) => q !== name);
          if (settings.queue_options[name]) {
            if (edit.kind === "rename")
              settings.queue_options[target] = settings.queue_options[name];
            delete settings.queue_options[name];
          }
          if (settings.default_queue === name) settings.default_queue = target;
          for (const job of downloads)
            if (job.queue === name) job.queue = target;
          for (const item of pending) {
            const request = item.request as any;
            if (request.queue === name) request.queue = target;
          }
          return;
        }
        if (command === "test_complete") {
          const job = downloads.find((j) => j.id === args.id);
          if (job) {
            job.status = "completed";
            job.downloaded = job.total || job.downloaded;
            job.speed = 0;
            if (
              settings.show_completion_dialogs &&
              !completions.includes(String(job.id))
            )
              completions.push(String(job.id));
          }
          return;
        }
        if (command === "test_unknown_total") {
          const job = downloads.find((j) => j.id === args.id);
          if (job) job.total = null;
          return;
        }
        if (command === "test_new_transfer") {
          const id = `fresh-${downloads.length + 1}`;
          downloads.push({
            ...baseline,
            id,
            filename: "Fresh-owned-fixture.bin",
            url: "https://example.test/fresh.bin",
            category: "Other",
            status: "downloading",
          });
          return id;
        }
        if (command === "check_update" && !updates) return null;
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
              (window as any).previewFilenameOverride ||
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
          } else if (item) {
            item.status = args.action === "pause" ? "paused" : "queued";
            item.pause_reason = args.action === "pause" ? "manual" : null;
          }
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
            if (paused && settings.queue_options[String(args.queue)]?.schedule)
              settings.queue_options[String(args.queue)].schedule.enabled =
                false;
          }
          for (const job of downloads.filter(
            (j) => args.queue === null || j.queue === args.queue,
          )) {
            if (paused && job.status === "downloading") {
              job.status = "paused";
              job.pause_reason = "queue";
            }
            if (
              !paused &&
              job.status === "paused" &&
              ["queue", "schedule"].includes(String(job.pause_reason))
            ) {
              job.status = "queued";
              job.pause_reason = null;
            }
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
          if (job) {
            job.status = args.status;
            if (args.status === "completed") {
              job.downloaded = job.total;
              job.speed = 0;
            }
          }
        }
        if (command === "test_offline") unavailable = true;
        return;
      };
      Object.defineProperty(window, "__TAURI_INTERNALS__", {
        value: { invoke },
        configurable: true,
      });
    },
    { populated, delay, updates, preferences },
  );
}
