// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, wait } from '../../packages/inkdive/src/test/dom';
import { buildManifest } from '../../scripts/updater-manifest.mjs';
import { useUpdater } from './use-updater';
import type { PendingUpdate, UpdaterClient } from './updater';
import type { UpdaterController } from './use-updater';

describe('buildManifest', () => {
  it('builds a Tauri v2 static manifest for both macOS architectures', () => {
    const manifest = buildManifest({
      version: '0.3.0',
      tag: 'v0.3.0',
      repo: 'RaulColino/inkdive',
      asset: 'Inkdive.app.tar.gz',
      signature: '  SIG123  \n',
      notes: ' Bug fixes \n',
      pubDate: '2027-01-02T00:00:00.000Z',
    });
    expect(manifest).toEqual({
      version: '0.3.0',
      notes: 'Bug fixes',
      pub_date: '2027-01-02T00:00:00.000Z',
      platforms: {
        'darwin-aarch64': {
          signature: 'SIG123',
          url: 'https://github.com/RaulColino/inkdive/releases/download/v0.3.0/Inkdive.app.tar.gz',
        },
        'darwin-x86_64': {
          signature: 'SIG123',
          url: 'https://github.com/RaulColino/inkdive/releases/download/v0.3.0/Inkdive.app.tar.gz',
        },
      },
    });
  });

  it('rejects empty signatures and missing fields', () => {
    expect(() => buildManifest({
      version: '0.3.0',
      tag: 'v0.3.0',
      repo: 'RaulColino/inkdive',
      asset: 'Inkdive.app.tar.gz',
      signature: '   ',
    })).toThrow(/signature/i);
  });
});

let latest!: UpdaterController;
let unmount = async () => {};

async function mountUpdater(
  client: UpdaterClient,
  saveAll: (strict?: boolean) => Promise<boolean> = async () => true,
  notify: (text: string, action?: () => void, actionLabel?: string, sticky?: boolean) => void = vi.fn(),
  startupDelay = 10,
) {
  function Harness() {
    latest = useUpdater({ saveAll, notify, client, startupDelay });
    return null;
  }
  ({ unmount } = await render(<Harness/>));
}

function makeUpdate(overrides: Partial<PendingUpdate> = {}): PendingUpdate {
  return {
    version: '0.3.0',
    notes: 'Faster startup.',
    downloadAndInstall: async onProgress => {
      onProgress({ downloaded: 50, total: 100 });
      onProgress({ downloaded: 100, total: 100 });
    },
    close: vi.fn(async () => {}),
    ...overrides,
  };
}

afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
});

describe('useUpdater', () => {
  it('checks silently on launch and notifies with an Update action', async () => {
    const update = makeUpdate();
    const notify = vi.fn();
    const client: UpdaterClient = {
      supported: true,
      currentVersion: async () => '0.2.0',
      check: vi.fn(async () => update),
      relaunch: vi.fn(async () => {}),
    };
    await mountUpdater(client, async () => true, notify, 10);
    await wait(30);
    expect(latest.version).toBe('0.2.0');
    expect(latest.state).toEqual({ status: 'available', version: '0.3.0', notes: 'Faster startup.' });
    expect(notify).toHaveBeenCalledWith('Inkdive 0.3.0 is available.', expect.any(Function), 'Update', true);
  });

  it('swallows silent launch check errors without alarming the user', async () => {
    const notify = vi.fn();
    const client: UpdaterClient = {
      supported: true,
      currentVersion: async () => '0.2.0',
      check: vi.fn(async () => { throw new Error('404 Not Found'); }),
      relaunch: vi.fn(async () => {}),
    };
    await mountUpdater(client, async () => true, notify, 10);
    await wait(30);
    expect(latest.state).toEqual({ status: 'idle' });
    expect(notify).not.toHaveBeenCalled();

    await act(async () => { await latest.checkForUpdates({ silent: false }); });
    expect(latest.state).toEqual({ status: 'error', message: '404 Not Found' });
  });

  it('translates missing release JSON errors into a friendlier message', async () => {
    const client: UpdaterClient = {
      supported: true,
      currentVersion: async () => '0.2.0',
      check: vi.fn(async () => { throw new Error('Could not fetch a valid release JSON from the remote'); }),
      relaunch: vi.fn(async () => {}),
    };
    await mountUpdater(client, async () => true, vi.fn(), -1);
    await act(async () => { await latest.checkForUpdates({ silent: false }); });
    expect(latest.state).toEqual({
      status: 'error',
      message: 'Could not reach the update manifest. Check your connection and try again.',
    });
  });

  it('reports up-to-date on manual check', async () => {
    const client: UpdaterClient = {
      supported: true,
      currentVersion: async () => '0.2.0',
      check: vi.fn(async () => null),
      relaunch: vi.fn(async () => {}),
    };
    await mountUpdater(client, async () => true, vi.fn(), -1);
    await act(async () => { await latest.checkForUpdates({ silent: false }); });
    expect(latest.state).toEqual({ status: 'up-to-date' });
  });

  it('blocks download when saveAll(true) reports conflicts', async () => {
    const downloadAndInstall = vi.fn(async () => {});
    const update = makeUpdate({ downloadAndInstall });
    const notify = vi.fn();
    const saveAll = vi.fn(async () => false);
    const client: UpdaterClient = {
      supported: true,
      currentVersion: async () => '0.2.0',
      check: async () => update,
      relaunch: vi.fn(async () => {}),
    };
    await mountUpdater(client, saveAll, notify, -1);
    await act(async () => { await latest.checkForUpdates({ silent: false }); });
    await act(async () => { await latest.installUpdate(); });
    expect(saveAll).toHaveBeenCalledWith(true);
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(client.relaunch).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('Resolve pending save conflicts before updating Inkdive.');
  });

  it('stays ready without re-downloading when a conflict appears mid-download', async () => {
    let canSave = true;
    const downloadAndInstall = vi.fn(async (onProgress: (p: { downloaded: number; total?: number }) => void) => {
      onProgress({ downloaded: 50, total: 100 });
      canSave = false;
      onProgress({ downloaded: 100, total: 100 });
    });
    const update = makeUpdate({ downloadAndInstall });
    const notify = vi.fn();
    const relaunch = vi.fn(async () => {});
    const client: UpdaterClient = {
      supported: true,
      currentVersion: async () => '0.2.0',
      check: async () => update,
      relaunch,
    };
    await mountUpdater(client, async () => canSave, notify, -1);
    await act(async () => { await latest.checkForUpdates({ silent: false }); });
    await act(async () => { await latest.installUpdate(); });
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(relaunch).not.toHaveBeenCalled();
    expect(latest.state).toEqual({ status: 'ready', version: '0.3.0' });
    expect(notify).toHaveBeenCalledWith(
      'Update downloaded. Resolve pending save conflicts, then restart Inkdive.',
      expect.any(Function),
      'Restart',
      true,
    );

    canSave = true;
    await act(async () => { await latest.installUpdate(); });
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });
});
