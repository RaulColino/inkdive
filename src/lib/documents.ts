import type { DocumentTab } from '../types';
import type { Draft } from './drafts';
import { isMissing, message } from './errors';

// The rules for an open page: what its text and status become after each event.
// `source` is the text in the editor, `saved` is the last text known to be on disk, and `disk` is a newer one that conflicts.

export const isPage = (path: string) => /\.mdx?$/i.test(path);
export const isText = (path: string) => /\.(mdx?|json|[jt]sx?|mjs|css|svg|txt|ya?ml)$/i.test(path);
export const unsaved = (tab: DocumentTab) => tab.source !== tab.saved;

/** Without `disk`, the file is gone and only its draft is left. */
export function openTab(path: string, disk: string | undefined, draft: Draft | undefined): DocumentTab {
  const mode = isPage(path) ? 'visual' : 'source';
  if (disk === undefined) return { path, mode, ...draft!, status: 'missing' };
  if (!draft || draft.source === disk) return { path, mode, source: disk, saved: disk, status: 'saved' };
  if (draft.saved === disk) return { path, mode, ...draft, status: 'modified' };
  // Keep the draft's own base text until a conflict is resolved, so a later restart still detects it.
  return { path, mode, ...draft, status: 'conflict', disk };
}
export function edited(tab: DocumentTab, source: string): DocumentTab {
  const waiting = tab.status === 'conflict' || tab.status === 'missing';
  return { ...tab, source, status: waiting ? tab.status : source === tab.saved ? 'saved' : 'modified', error: undefined };
}
/** `written` is the text that reached the disk. The page may have changed again since. */
export function afterSave(tab: DocumentTab, written: string): DocumentTab {
  return { ...tab, saved: written, status: tab.source === written ? 'saved' : 'modified', error: undefined };
}
/** `disk` is the text that was found instead of the expected one. */
export function afterFailedSave(tab: DocumentTab, error: unknown, missing: boolean, disk: string | undefined): DocumentTab {
  return { ...tab, status: missing ? 'missing' : disk !== undefined ? 'conflict' : 'error', error: message(error), disk };
}
export function unreadable(tab: DocumentTab, error: unknown): DocumentTab {
  return { ...tab, status: isMissing(error) ? 'missing' : 'error', error: message(error), disk: undefined };
}
/** Another program may have changed the file, which now contains `disk`. */
export function withDisk(tab: DocumentTab, disk: string): DocumentTab {
  const settled = { ...tab, disk: undefined, error: undefined };
  if (disk === tab.saved) return ['missing', 'error', 'conflict'].includes(tab.status) ? { ...settled, status: unsaved(tab) ? 'modified' : 'saved' } : tab;
  if (!unsaved(tab) || tab.source === disk) return { ...settled, source: disk, saved: disk, status: 'saved' };
  return { ...tab, status: 'conflict', disk };
}
export function resolved(tab: DocumentTab, keepEdits: boolean): DocumentTab {
  if (tab.disk === undefined) return tab;
  return { ...tab, source: keepEdits ? tab.source : tab.disk, saved: tab.disk, disk: undefined, status: keepEdits ? 'modified' : 'saved', error: undefined };
}
/** The file is now at `path`, and may have new links inside. */
export function movedTab(tab: DocumentTab, path: string, disk: string): DocumentTab {
  if (unsaved(tab)) return { ...tab, path, status: 'conflict', disk };
  return { ...tab, path, source: disk, saved: disk, status: 'saved', error: undefined, disk: undefined };
}
