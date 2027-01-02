import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from './errors';
import { defaultUpdaterClient } from './updater';
import type { PendingUpdate, UpdaterClient } from './updater';

export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date' }
  | { status: 'available'; version: string; notes: string }
  | { status: 'downloading'; version: string; downloaded: number; total?: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string };

interface Options {
  saveAll: (strict?: boolean) => Promise<boolean>;
  notify: (text: string, action?: () => void, actionLabel?: string, sticky?: boolean) => void;
  client?: UpdaterClient;
  startupDelay?: number;
}

export function useUpdater({
  saveAll,
  notify,
  client = defaultUpdaterClient,
  startupDelay = 3000,
}: Options) {
  const [version, setVersion] = useState('');
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  const pendingRef = useRef<PendingUpdate | null>(null);
  const stateRef = useRef<UpdateState>(state);
  stateRef.current = state;
  const saveAllRef = useRef(saveAll);
  saveAllRef.current = saveAll;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const clientRef = useRef(client);
  clientRef.current = client;

  const setPending = (next: PendingUpdate | null) => {
    const previous = pendingRef.current;
    pendingRef.current = next;
    if (previous && previous !== next) {
      void previous.close?.().catch(() => {});
    }
  };

  useEffect(() => {
    let mounted = true;
    if (client.supported) {
      void client.currentVersion()
        .then(current => { if (mounted) setVersion(current); })
        .catch(() => {});
    }
    return () => {
      mounted = false;
      setPending(null);
    };
  }, [client]);

  const restartToUpdate = useCallback(async () => {
    if (!await saveAllRef.current(true)) {
      notifyRef.current('Resolve pending save conflicts before restarting Inkdive.');
      return false;
    }
    try {
      await clientRef.current.relaunch();
      return true;
    } catch (error) {
      notifyRef.current('Could not restart Inkdive. ' + message(error));
      return false;
    }
  }, []);

  const installUpdate = useCallback(async () => {
    if (stateRef.current.status === 'ready') {
      await restartToUpdate();
      return;
    }
    const pending = pendingRef.current;
    if (!pending || stateRef.current.status === 'downloading') return;
    if (!await saveAllRef.current(true)) {
      notifyRef.current('Resolve pending save conflicts before updating Inkdive.');
      return;
    }
    setState({ status: 'downloading', version: pending.version, downloaded: 0 });
    try {
      await pending.downloadAndInstall(progress => {
        setState({
          status: 'downloading',
          version: pending.version,
          downloaded: progress.downloaded,
          total: progress.total,
        });
      });
      const readyVersion = pending.version;
      setPending(null);
      setState({ status: 'ready', version: readyVersion });
      if (!await saveAllRef.current(true)) {
        notifyRef.current('Update downloaded. Resolve pending save conflicts, then restart Inkdive.', () => void restartToUpdate(), 'Restart', true);
        return;
      }
      await clientRef.current.relaunch();
    } catch (error) {
      const detail = message(error);
      setState({ status: 'error', message: detail });
      notifyRef.current('Could not install update. ' + detail);
    }
  }, [restartToUpdate]);

  const checkForUpdates = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!clientRef.current.supported) return;
    const currentStatus = stateRef.current.status;
    if (currentStatus === 'checking' || currentStatus === 'downloading' || currentStatus === 'ready') return;
    if (!silent) setState({ status: 'checking' });
    try {
      const found = await clientRef.current.check();
      if (!found) {
        setPending(null);
        setState(silent ? { status: 'idle' } : { status: 'up-to-date' });
        return;
      }
      setPending(found);
      setState({ status: 'available', version: found.version, notes: found.notes });
      if (silent) {
        notifyRef.current(`Inkdive ${found.version} is available.`, () => void installUpdate(), 'Update', true);
      }
    } catch (error) {
      if (silent) {
        setState(prev => prev.status === 'checking' ? { status: 'idle' } : prev);
        return;
      }
      const raw = message(error);
      const friendly = /could not fetch a valid release json/i.test(raw)
        ? 'Could not reach the update manifest. Check your connection and try again.'
        : raw;
      setState({ status: 'error', message: friendly });
    }
  }, [installUpdate]);

  useEffect(() => {
    if (!client.supported || startupDelay < 0) return;
    const timer = setTimeout(() => {
      void checkForUpdates({ silent: true });
    }, startupDelay);
    return () => clearTimeout(timer);
  }, [client.supported, startupDelay, checkForUpdates]);

  return {
    supported: client.supported,
    version,
    state,
    checkForUpdates,
    installUpdate,
    restartToUpdate,
  };
}

export type UpdaterController = ReturnType<typeof useUpdater>;
