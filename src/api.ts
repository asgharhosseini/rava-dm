import { invoke } from "@tauri-apps/api/core";
import type {
  AddRequest,
  Intake,
  PreviewInfo,
  DestinationCheck,
  Settings,
  Snapshot,
  QueueEdit,
} from "./types";
import { links } from "./types";

export const isDesktop = () => "__TAURI_INTERNALS__" in window;
export const api = {
  extensionSetupStatus: () =>
    invoke<{ should_prompt: boolean; chrome_available: boolean }>(
      "extension_setup_status",
    ),
  extensionSetupDismiss: (decision: "later" | "never") =>
    invoke<void>("extension_setup_dismiss", { decision }),
  extensionSetupPrepare: () =>
    invoke<string>("extension_setup_prepare", { consent: true }),
  extensionSetupOpen: (target: "chrome" | "folder") =>
    invoke<void>("extension_setup_open", { target }),
  snapshot: () => invoke<Snapshot>("snapshot"),
  cancelEndAction: () => invoke<void>("cancel_end_action"),
  setDownloadEndAction: (
    id: string,
    action: import("./types").EndAction | null,
  ) => invoke<void>("set_download_end_action", { id, action }),
  add: (request: AddRequest) => invoke<Intake>("add_download", { request }),
  preview: (request: AddRequest) =>
    invoke<PreviewInfo>("preview_download", { request }),
  destination: (directory: string, filename: string, size: number | null) =>
    invoke<DestinationCheck>("check_destination", {
      directory,
      filename,
      size,
    }),
  confirm: (
    id: string,
    request: AddRequest,
    remember: boolean,
    size: number | null,
  ) => invoke<Intake>("confirm_intake", { id, request, remember, size }),
  decline: (id: string) => invoke<Intake>("decline_intake", { id }),
  control: (id: string, action: "pause" | "resume" | "remove") =>
    invoke<void>("control_download", { id, action }),
  controlQueue: (queue: string | null, paused: boolean) =>
    invoke<void>("control_queue", { queue, paused }),
  startQueue: (queue: string) => invoke<void>("start_queue", { queue }),
  saveQueueOptions: (queue: string, options: import("./types").QueueOptions) =>
    invoke<void>("save_queue_options", { queue, options }),
  openProgress: (id: string) => invoke<void>("open_progress_window", { id }),
  closeProgress: () => invoke<void>("close_progress_window"),
  progressOnTop: (value: boolean) =>
    invoke<void>("set_progress_window_on_top", { value }),
  retryFailed: (queue: string | null) =>
    invoke<number>("retry_failed", { queue }),
  clearCompleted: (ids: string[]) => invoke<number>("clear_completed", { ids }),
  replaceUrl: (id: string, url: string) =>
    invoke<void>("replace_url", { id, url }),
  saveSettings: (settings: Settings) =>
    invoke<void>("save_settings", { settings }),
  resetSettings: () => invoke<Settings>("reset_settings"),
  acknowledgeCompletion: (id: string, disable: boolean) =>
    invoke<void>("acknowledge_completion", { id, disable }),
  editQueue: (edit: QueueEdit) => invoke<void>("edit_queue", { edit }),
  moveDownloads: (ids: string[], target: string) =>
    invoke<void>("move_downloads", { ids, target }),
  setDownloadLimits: (
    id: string,
    connections: number | null,
    speed: number | null,
  ) => invoke<void>("set_download_limits", { id, connections, speed }),
  openFile: (id: string) => invoke<void>("open_file", { id }),
  openWith: (id: string) => invoke<boolean>("open_with", { id }),
  openFolder: (id: string) => invoke<void>("open_folder", { id }),
  registerBrowser: (browser: string, extensionId: string) =>
    invoke<string>("register_browser_host", { browser, extensionId }),
  external: (target: "github" | "donate" | "releases") =>
    isDesktop()
      ? invoke<void>("open_external", { target })
      : Promise.resolve(
          window.open(
            target === "releases"
              ? "https://github.com/asgharhosseini/rava-dm/releases"
              : links[target],
            "_blank",
            "noopener,noreferrer",
          ),
        ),
};
