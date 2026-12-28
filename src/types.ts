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
}
export interface AddRequest {
  url: string;
  filename?: string;
  directory?: string;
  queue?: string;
  start_at?: number;
  paused?: boolean;
  expected_sha256?: string;
}
export interface Snapshot {
  downloads: Download[];
  settings: Settings;
  version: string;
}
export const links = {
  github: "https://github.com/asgharhosseini",
  donate: "https://donofa.ir/asgharhosseiniv",
};
