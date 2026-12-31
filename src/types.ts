export type Status =
  | "queued"
  | "scheduled"
  | "downloading"
  | "pausing"
  | "paused"
  | "completed"
  | "failed";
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
}
export interface AddRequest {
  media?: { kind: "split" | "hls" | "dash"; audio_url?: string };
  url: string;
  filename?: string;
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
