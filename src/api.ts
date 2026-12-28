import { invoke } from '@tauri-apps/api/core';
import type { AddRequest, Download, Settings, Snapshot } from './types';
import { links } from './types';

export const isDesktop = () => '__TAURI_INTERNALS__' in window;
export const api = {
  snapshot: () => invoke<Snapshot>('snapshot'),
  add: (request: AddRequest) => invoke<Download>('add_download', { request }),
  control: (id: string, action: 'pause' | 'resume' | 'remove') => invoke<void>('control_download', { id, action }),
  replaceUrl: (id: string, url: string) => invoke<void>('replace_url', { id, url }),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  openFolder: (id: string) => invoke<void>('open_folder', { id }),
  external: (target: 'github' | 'donate') => isDesktop() ? invoke<void>('open_external', { target }) : Promise.resolve(window.open(links[target], '_blank', 'noopener,noreferrer')),
};
