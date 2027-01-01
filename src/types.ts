export type Status =
  | "queued"
  | "scheduled"
  | "downloading"
  | "pausing"
  | "paused"
  | "completed"
  | "failed";
export type EndAction = "none" | "quit" | "sleep" | "shutdown";
export interface EndNotice {
  event: {
    id: string;
    download_id: string;
    queue: string;
    name: string;
    source: "download" | "queue";
    action: EndAction;
  };
  execute_at: number | null;
  error: string | null;
}
export interface Segment {
  index: number;
  start: number;
  end: number | null;
  downloaded: number;
  complete: boolean;
}
export interface Download {
  id: string;
  url: string;
  filename: string;
  directory: string;
  status: Status;
  category: string;
  queue: string;
  created_at: number;
  start_at: number | null;
  total: number | null;
  downloaded: number;
  speed: number;
  connections: number;
  resumable: boolean;
  etag: string | null;
  last_modified: string | null;
  segments: Segment[];
  error: string | null;
  sha256: string | null;
  expected_sha256: string | null;
  referer: string | null;
  user_agent: string | null;
  connection_limit?: number | null;
  speed_limit_kib?: number | null;
  media?: { kind: "split" | "hls" | "dash"; audio_url?: string | null } | null;
  pause_reason?: "manual" | "queue" | "schedule" | "interrupted" | null;
  end_action?: EndAction | null;
}
export interface Settings {
  download_dir: string;
  max_downloads: number;
  connections: number;
  speed_limit_kib: number;
  proxy: string | null;
  categorize: boolean;
  theme: "system" | "light" | "dark";
  language: "en" | "fa";
  last_download_dir?: string | null;
  last_queue?: string;
  saved_queues?: string[];
  downloads_paused?: boolean;
  paused_queues?: string[];
  show_completion_dialogs?: boolean;
  default_queue?: string;
  remember_last_queue?: boolean;
  naming_mode?: "smart" | "original" | "page_title";
  progress_auto_open?: boolean;
  progress_always_on_top?: boolean;
  queue_options?: Record<string, QueueOptions>;
  download_end_action?: EndAction;
  end_action_delay?: number;
}
export interface QueueOptions {
  end_action?: EndAction;
  max_downloads: number | null;
  order: "oldest" | "newest" | "name" | "size";
  schedule: {
    enabled: boolean;
    start_at: number;
    stop_at: number | null;
    started?: boolean;
    finished?: boolean;
  } | null;
}
export interface AddRequest {
  end_action?: EndAction | null;
  media?: { kind: "split" | "hls" | "dash"; audio_url?: string };
  url: string;
  filename?: string;
  filename_is_suggestion?: boolean;
  page_title?: string;
  media_title?: string;
  directory?: string;
  queue?: string;
  start_at?: number;
  paused?: boolean;
  expected_sha256?: string;
  referer?: string;
  user_agent?: string;
  connection_limit?: number;
  speed_limit_kib?: number;
}
export interface Intake {
  id: string;
  request: AddRequest;
  capture: boolean;
  state:
    "awaiting" | "ready" | "committed" | "activated" | "declined" | "expired";
  created_at: number;
  expires_at: number;
  download_id: string | null;
  remember: boolean;
}
export interface PreviewInfo {
  filename: string;
  size: number | null;
  mime: string | null;
  final_url: string;
  warning: string | null;
  directory: string;
  category: string;
}
export interface DestinationCheck {
  path: string;
  available: number | null;
  exists: boolean;
}
export interface Snapshot {
  end_action?: EndNotice | null;
  downloads: Download[];
  settings: Settings;
  version: string;
  pending?: Intake[];
  completions?: string[];
  queues?: string[];
}
export type QueueEdit =
  | { kind: "create"; name: string }
  | { kind: "rename"; name: string; new_name: string }
  | { kind: "delete"; name: string; target?: string };
export const links = {
  github: "https://github.com/asgharhosseini",
  donate: "https://donofa.ir/asgharhosseiniv",
};
