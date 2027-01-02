import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { check } from '@tauri-apps/plugin-updater';
import { native } from './bridge';

export interface UpdateProgress {
  downloaded: number;
  total?: number;
}

export interface PendingUpdate {
  version: string;
  notes: string;
  downloadAndInstall: (onProgress: (progress: UpdateProgress) => void) => Promise<void>;
  close?: () => Promise<void>;
}

export interface UpdaterClient {
  supported: boolean;
  currentVersion: () => Promise<string>;
  check: () => Promise<PendingUpdate | null>;
  relaunch: () => Promise<void>;
}

export const defaultUpdaterClient: UpdaterClient = {
  supported: native,
  async currentVersion() {
    if (!native) return '';
    return getVersion();
  },
  async check() {
    if (!native) return null;
    const found = await check();
    if (!found) return null;
    return {
      version: found.version,
      notes: found.body?.trim() || '',
      async downloadAndInstall(onProgress) {
        let downloaded = 0;
        let total: number | undefined;
        await found.downloadAndInstall(event => {
          if (event.event === 'Started') {
            total = event.data.contentLength ?? undefined;
            downloaded = 0;
            onProgress({ downloaded, total });
          } else if (event.event === 'Progress') {
            downloaded += event.data.chunkLength;
            onProgress({ downloaded, total });
          } else if (event.event === 'Finished') {
            onProgress({ downloaded: total ?? downloaded, total });
          }
        });
      },
      close: () => found.close(),
    };
  },
  async relaunch() {
    await relaunch();
  },
};
