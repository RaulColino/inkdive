/** Unsaved text kept outside the project so it survives a crash, a conflict, or a file deleted on disk. */
export interface Draft { source: string; saved: string }
const KEY = 'inkdive.drafts';

export function readStored<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}
/** Storage can be full or unavailable. Report that instead of throwing, which would unmount the app. */
export function writeStored(key: string, value: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
const draftKey = (root: string, path: string) => root + '::' + path;

export function readDraft(root: string, path: string): Draft | undefined {
  const draft = readStored<Record<string, Draft>>(KEY, {})[draftKey(root, path)];
  return draft && draft.source !== draft.saved ? draft : undefined;
}
export function draftPaths(root: string): string[] {
  const prefix = draftKey(root, '');
  return Object.entries(readStored<Record<string, Draft>>(KEY, {}))
    .filter(([key, draft]) => key.startsWith(prefix) && draft.source !== draft.saved)
    .map(([key]) => key.slice(prefix.length));
}
export function removeDraft(root: string, path: string): void {
  const drafts = readStored<Record<string, Draft>>(KEY, {});
  delete drafts[draftKey(root, path)];
  writeStored(KEY, drafts);
}
export function syncDrafts(root: string, tabs: Array<Draft & { path: string }>): boolean {
  const drafts = readStored<Record<string, Draft>>(KEY, {});
  for (const { path, source, saved } of tabs) {
    if (source !== saved) drafts[draftKey(root, path)] = { source, saved };
    else delete drafts[draftKey(root, path)];
  }
  return writeStored(KEY, drafts);
}
