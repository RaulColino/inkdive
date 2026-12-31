import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { DocumentTab } from '../types';
import { bridge } from './bridge';
import { afterFailedSave, afterSave, edited, isText, movedTab, openTab, resolved, unreadable, unsaved, withDisk } from './documents';
import { readDraft, removeDraft, syncDrafts } from './drafts';
import { isConflict, isMissing, message } from './errors';
import { basename, movedPath } from './references';

const AUTOSAVE = 700;
const read = async (path: string) => (await bridge.read(path)).content;

interface Options {
  /** The open folder. Empty until there is one. */
  root: RefObject<string>;
  /** True while files are moved or deleted, when the disk and the open pages do not match yet. */
  busy: RefObject<boolean>;
  /** Reload the list of files. */
  refresh: () => Promise<void>;
  notify: (text: string) => void;
}

/**
 * The open pages: saving, conflicts with the disk, and recovery drafts.
 *
 * The file watcher, the shortcuts, and the window keep functions from the first render, and a page can change during any
 * `await`. So read pages from `latest`, not from `tabs`. Only `close`, `removed`, and `moved` use the state of their render.
 */
export function useDocuments({ root, busy, refresh, notify }: Options) {
  const [tabs, setTabs] = useState<DocumentTab[]>([]), latest = useRef<DocumentTab[]>([]);
  const [active, setActive] = useState('');
  const saving = useRef(new Map<string, Promise<boolean>>());
  const draftsFull = useRef(false);

  const commit = (next: DocumentTab[]) => { latest.current = next; setTabs(next); };
  const find = (path: string) => latest.current.find(tab => tab.path === path);
  const patch = (path: string, change: (tab: DocumentTab) => DocumentTab) => commit(latest.current.map(tab => tab.path === path ? change(tab) : tab));
  const keepOnly = (stays: (tab: DocumentTab) => boolean) => {
    const remaining = latest.current.filter(stays);
    commit(remaining);
    if (!remaining.some(tab => tab.path === active)) setActive(remaining.at(-1)?.path || '');
  };

  /** Close every page without saving, before another folder opens. */
  const reset = () => { commit([]); setActive(''); };

  /** False when the page could not be shown. The reason has been reported. */
  const open = async (path: string): Promise<boolean> => {
    if (!isText(path)) { notify('This file can be managed from the sidebar, but is not a text document.'); return false; }
    if (find(path)) { setActive(path); return true; }
    const folder = root.current, draft = readDraft(folder, path);
    let disk: string | undefined;
    try { disk = await read(path); }
    catch (error) { if (!draft || !isMissing(error)) { notify(message(error)); return false; } }
    if (root.current !== folder) return false;
    if (!find(path)) {
      const tab = openTab(path, disk, draft);
      commit([...latest.current, tab]);
      if (tab.status !== 'saved') notify('Recovered your unsaved edits to ' + basename(path) + '.');
    }
    setActive(path);
    return true;
  };

  const write = async ({ path, source, saved }: DocumentTab): Promise<boolean> => {
    patch(path, tab => ({ ...tab, status: 'saving', error: undefined }));
    try {
      await bridge.write(path, source, saved);
      patch(path, tab => afterSave(tab, source));
      return true;
    } catch (error) {
      let disk: string | undefined, missing = isMissing(error);
      if (isConflict(error)) try { disk = await read(path); } catch (failure) { missing = isMissing(failure); }
      patch(path, tab => afterFailedSave(tab, error, missing, disk));
      return false;
    }
  };
  /** True when nothing is left to save. */
  const save = async (path: string): Promise<boolean> => {
    const pending = saving.current.get(path);
    if (pending) { await pending; return save(path); }
    const tab = find(path);
    if (!tab) return true;
    if (tab.status === 'conflict') return false;
    if (!unsaved(tab)) return true;
    if (tab.status === 'missing') return false;
    const task = write(tab);
    saving.current.set(path, task);
    try { return await task; } finally { saving.current.delete(path); }
  };
  /** A page deleted on disk keeps its draft and must not block other work. `strict` also stops for those. */
  const saveAll = async (strict = false): Promise<boolean> => {
    for (const { path } of latest.current) {
      if (await save(path)) continue;
      if (strict || find(path)?.status !== 'missing') return false;
    }
    return true;
  };

  /** Compare the open pages with the disk, after another program may have changed it. */
  const reconcile = async () => {
    if (busy.current || !root.current) return;
    await refresh();
    for (const { path } of [...latest.current]) {
      const before = find(path);
      if (!before || saving.current.has(path)) continue;
      let disk: string | undefined, failure: unknown;
      try { disk = await read(path); } catch (error) { failure = error; }
      patch(path, tab => {
        // A save that ran during this read makes the result stale. Its own disk event follows.
        if (tab.saved !== before.saved || saving.current.has(path)) return tab;
        return disk === undefined ? unreadable(tab, failure) : withDisk(tab, disk);
      });
    }
  };

  const close = async (path: string) => {
    if (await save(path)) return keepOnly(tab => tab.path !== path);
    setActive(path);
    notify(find(path)?.status === 'missing' ? 'This page was deleted on disk. Save it again or discard your edits first.' : 'Save or resolve this page before closing it.');
  };
  /** Write a page that was deleted on disk as a new file. */
  const saveAgain = async ({ path, source }: DocumentTab) => {
    patch(path, tab => ({ ...tab, status: 'saving' }));
    try {
      await bridge.create(path, false, source);
      patch(path, tab => afterSave(tab, source));
      await refresh();
    } catch (error) {
      patch(path, tab => ({ ...tab, status: 'missing' }));
      notify(message(error));
      await reconcile(); // The file may have come back in the meantime.
    }
  };
  const discard = (path: string) => { removeDraft(root.current, path); keepOnly(tab => tab.path !== path); };

  /** A file or folder was deleted here. */
  const removed = (path: string) => keepOnly(tab => tab.path !== path && !tab.path.startsWith(path + '/'));
  /** A file or folder was moved here, which may also have changed links in other open pages. */
  const moved = async (from: string, to: string) => {
    const next: DocumentTab[] = [];
    for (const tab of latest.current) {
      const path = movedPath(tab.path, from, to);
      if (path !== tab.path) removeDraft(root.current, tab.path);
      // The move is already done, so a page that cannot be read must not turn it into a failure.
      try { next.push(movedTab(tab, path, await read(path))); }
      catch (error) { next.push(unreadable({ ...tab, path }, error)); }
    }
    commit(next);
    setActive(movedPath(active, from, to));
  };

  useEffect(() => {
    const timers = tabs.filter(tab => tab.status === 'modified').map(tab => setTimeout(() => void save(tab.path), AUTOSAVE));
    const stored = syncDrafts(root.current, tabs);
    if (!stored && !draftsFull.current) notify('There is no room left for recovery drafts. Autosave still works, but unsaved text would not survive a crash.');
    draftsFull.current = !stored;
    return () => timers.forEach(clearTimeout);
  }, [tabs]);

  return {
    tabs, active, current: tabs.find(tab => tab.path === active), setActive, find,
    reset, open, close, save, saveAll, saveAgain, discard, reconcile, removed, moved,
    edit: (path: string, source: string) => patch(path, tab => edited(tab, source)),
    resolve: (path: string, keepEdits: boolean) => patch(path, tab => resolved(tab, keepEdits)),
    setMode: (path: string, mode: DocumentTab['mode']) => patch(path, tab => ({ ...tab, mode })),
  };
}
export type Documents = ReturnType<typeof useDocuments>;
