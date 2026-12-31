import { describe, expect, it } from 'vitest';
import type { DocumentTab } from '../types';
import { afterFailedSave, afterSave, edited, movedTab, openTab, resolved, unreadable, withDisk } from './documents';

const tab = (change: Partial<DocumentTab> = {}): DocumentTab => ({ path: 'a.mdx', mode: 'visual', source: 'old', saved: 'old', status: 'saved', ...change });
const mine = tab({ source: 'mine', status: 'modified' });
const conflict = tab({ source: 'mine', status: 'conflict', disk: 'theirs', error: 'Changed.' });
const missing = 'MISSING: This item no longer exists on disk.';

describe('opening a page', () => {
  it('shows the disk when there is no draft, or the draft was already saved', () => {
    expect(openTab('a.mdx', 'old', undefined)).toEqual(tab());
    expect(openTab('a.mdx', 'mine', { source: 'mine', saved: 'old' })).toEqual(tab({ source: 'mine', saved: 'mine' }));
  });
  it('brings back a draft, and keeps its base text when the disk has changed', () => {
    const draft = { source: 'mine', saved: 'old' };
    expect(openTab('a.mdx', 'old', draft)).toEqual(mine);
    expect(openTab('a.mdx', 'theirs', draft)).toEqual(tab({ ...draft, status: 'conflict', disk: 'theirs' }));
    expect(openTab('a.mdx', undefined, draft)).toEqual(tab({ ...draft, status: 'missing' }));
  });
  it('opens other text files as source', () => expect(openTab('meta.json', '{}', undefined).mode).toBe('source'));
});

describe('editing and saving', () => {
  it('knows when an edit returns to the saved text', () => {
    expect(edited(tab(), 'mine').status).toBe('modified');
    expect(edited(mine, 'old').status).toBe('saved');
  });
  it('does not let typing hide a conflict or a deleted page', () => {
    for (const status of ['conflict', 'missing'] as const) expect(edited(tab({ status }), 'mine').status).toBe(status);
  });
  it('stays unsaved when the page changed during the save', () => {
    expect(afterSave(tab({ source: 'mine', status: 'saving' }), 'mine')).toEqual(tab({ source: 'mine', saved: 'mine' }));
    expect(afterSave(tab({ source: 'mine more', status: 'saving' }), 'mine')).toEqual(tab({ source: 'mine more', saved: 'mine', status: 'modified' }));
  });
  it('tells a conflict, a deleted file, and other failures apart, and keeps the edits', () => {
    expect(afterFailedSave(mine, 'CONFLICT: Changed.', false, 'theirs')).toEqual(conflict);
    expect(afterFailedSave(mine, missing, true, undefined)).toMatchObject({ source: 'mine', saved: 'old', status: 'missing' });
    expect(afterFailedSave(mine, new Error('Disk full.'), false, undefined)).toMatchObject({ source: 'mine', saved: 'old', status: 'error', error: 'Disk full.' });
  });
});

describe('changes by other programs', () => {
  it('loads the new text only when there are no edits to lose', () => {
    expect(withDisk(tab(), 'theirs')).toEqual(tab({ source: 'theirs', saved: 'theirs' }));
    expect(withDisk(mine, 'theirs')).toEqual({ ...mine, status: 'conflict', disk: 'theirs' });
    expect(withDisk(mine, 'mine')).toEqual(tab({ source: 'mine', saved: 'mine' }));
  });
  it('leaves a page alone when its file did not change', () => {
    expect(withDisk(mine, 'old')).toBe(mine);
    const saving = tab({ source: 'mine', status: 'saving' });
    expect(withDisk(saving, 'old')).toBe(saving);
  });
  it('settles when the expected text comes back', () => {
    expect(withDisk(conflict, 'old')).toEqual(mine);
    expect(withDisk(tab({ status: 'missing', error: 'Gone.' }), 'old')).toEqual(tab());
  });
  it('keeps the text of a file that cannot be read', () => {
    expect(unreadable(mine, missing)).toMatchObject({ source: 'mine', status: 'missing', error: 'This item no longer exists on disk.' });
    expect(unreadable(conflict, 'Permission denied.')).toMatchObject({ source: 'mine', status: 'error', disk: undefined });
  });
});

describe('resolving a conflict', () => {
  it('uses the chosen text, and saves over the version that was shown', () => {
    expect(resolved(conflict, false)).toEqual(tab({ source: 'theirs', saved: 'theirs' }));
    expect(resolved(conflict, true)).toEqual(tab({ source: 'mine', saved: 'theirs', status: 'modified' }));
  });
  it('does nothing without a version from the disk', () => expect(resolved(mine, false)).toBe(mine));
});

it('follows a moved file, and asks when it has unsaved edits', () => {
  expect(movedTab(tab(), 'b.mdx', 'new links')).toEqual(tab({ path: 'b.mdx', source: 'new links', saved: 'new links' }));
  expect(movedTab(mine, 'b.mdx', 'new links')).toEqual({ ...mine, path: 'b.mdx', status: 'conflict', disk: 'new links' });
});
