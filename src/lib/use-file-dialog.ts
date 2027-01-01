import { useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import type { Entry, MovePlan } from '../types';
import { bridge, flatten } from './bridge';
import { isPage } from './documents';
import { readStored, writeStored } from './drafts';
import { message } from './errors';
import { basename, planMove } from './references';
import type { Documents } from './use-documents';

const LAST_DELETED = 'inkdive.lastDeleted';

/** `path` is the item to change, and `value` is the path that was typed. A move has a `plan` once it is ready for review. */
export interface FileAction { kind: 'create' | 'folder' | 'move' | 'delete'; path: string; value: string; plan?: MovePlan; error?: string }
interface Deleted { root: string; id: string; path: string }
interface Options {
  root: RefObject<string>;
  /** Set while files change, so that the open pages are not compared with a half-changed disk. */
  busy: RefObject<boolean>;
  entries: Entry[];
  documents: Documents;
  openFile: (path: string) => Promise<void>;
  refresh: () => Promise<void>;
  notify: (text: string, action?: () => void, actionLabel?: string) => void;
}

function checkedPath(value: string) {
  const path = value.trim();
  if (!path || path.startsWith('/') || path.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.inkdive-'))) throw new Error('Use a relative path inside this folder.');
  return path;
}

/** Creating, moving, and deleting files, and the dialog that asks about it. */
export function useFileDialog({ root, busy, entries, documents, openFile, refresh, notify }: Options) {
  const [action, setAction] = useState<FileAction | null>(null), [working, setWorking] = useState(false);
  const [lastDeleted, setLastDeleted] = useState<Deleted | null>(readStored(LAST_DELETED, null));

  const restore = async (id: string) => {
    try {
      const path = await bridge.restore(id);
      setLastDeleted(null);
      try { localStorage.removeItem(LAST_DELETED); } catch { /* Ignore storage errors. */ }
      await refresh();
      notify('Restored ' + basename(path) + '.');
    } catch (error) { notify(message(error)); }
  };
  const remove = async ({ path }: FileAction) => {
    const item = await bridge.remove(path), record = { ...item, root: root.current };
    setLastDeleted(record);
    writeStored(LAST_DELETED, record);
    documents.removed(path);
    setAction(null);
    await refresh();
    notify('Moved ' + basename(path) + ' to recovery.', () => void restore(item.id), 'Undo');
  };
  /** The first time, this only plans the move and shows the plan. */
  const move = async (current: FileAction, to: string) => {
    const { path: from, plan } = current;
    if (to === from) { setAction(null); return; }
    if (!plan) {
      const files = await bridge.texts(), paths = flatten(entries).map(entry => entry.path);
      setAction({ ...current, value: to, plan: planMove(files, from, to, paths), error: undefined });
      return;
    }
    await bridge.move(from, to, plan.patches);
    await documents.moved(from, to);
    await refresh();
    setAction(null);
    notify('Moved ' + basename(to) + ' · updated ' + plan.patches.length + ' file' + (plan.patches.length === 1 ? '' : 's') + '.');
  };
  const create = async ({ kind }: FileAction, path: string) => {
    if (kind === 'create' && !basename(path).includes('.')) path += '.mdx';
    await bridge.create(path, kind === 'folder', isPage(path) ? '# ' + basename(path).replace(/\.mdx?$/i, '').replace(/[-_]/g, ' ') + '\n\n' : '');
    await refresh();
    setAction(null);
    if (kind === 'create') await openFile(path);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!action || working) return;
    if (!await documents.saveAll()) { setAction({ ...action, error: 'Resolve pending save conflicts before changing files.' }); return; }
    setWorking(true);
    busy.current = true;
    try {
      if (action.kind === 'delete') await remove(action);
      else {
        // Checked before anything is awaited, so the field is not disabled and keeps its focus.
        const path = checkedPath(action.value);
        await (action.kind === 'move' ? move(action, path) : create(action, path));
      }
    } catch (error) { setAction(current => current ? { ...current, error: message(error) } : current); }
    finally { setWorking(false); busy.current = false; }
  };

  return {
    action, working, lastDeleted, change: setAction, submit, restore,
    close: () => { if (!busy.current) setAction(null); },
    startCreate: (directory = false, folder = '') => setAction({ kind: directory ? 'folder' : 'create', path: folder, value: (folder ? folder + '/' : '') + (directory ? 'New folder' : 'new-page.mdx') }),
    /** Without `folder`, the dialog starts from the current path. */
    startMove: (path: string, folder?: string) => setAction({ kind: 'move', path, value: folder === undefined ? path : (folder ? folder + '/' : '') + basename(path) }),
    startDelete: (path: string) => setAction({ kind: 'delete', path, value: '' }),
  };
}
