// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { button, click, editorOf, render, typeAt, wait } from '../packages/inkdive/src/test/dom';

const disk = vi.hoisted(() => ({ files: {} as Record<string, string>, unavailable: [] as string[], changed: () => {} }));
// A disk with the same rules and error text as src-tauri/src/lib.rs, underneath the real bridge.
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (command: string, args: any = {}) => {
    const { files } = disk;
    const need = (path: string) => { if (!(path in files)) throw 'MISSING: This item no longer exists on disk.'; return files[path]; };
    const entries = () => Object.keys(files).map(path => ({ path, name: path, directory: false, children: [] }));
    switch (command) {
      case 'sample_path': return '/samples';
      case 'open_workspace':
        if (disk.unavailable.includes(args.root)) throw 'The disk is not connected.';
        return { root: args.root, name: 'docs', entries: entries(), recovered: false };
      case 'list_workspace': return entries();
      case 'read_file': return { path: args.path, content: need(args.path) };
      case 'read_workspace_text': return Object.entries(files).map(([path, content]) => ({ path, content }));
      case 'write_file':
        if (need(args.path) !== args.expected) throw 'CONFLICT: This file changed on disk.';
        files[args.path] = args.content; return;
      case 'create_entry':
        if (args.path in files) throw 'A file or folder already exists at that path.';
        files[args.path] = args.content; return;
      case 'move_entry': files[args.to] = need(args.from); delete files[args.from]; return;
    }
  },
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (_: string, callback: () => void) => { disk.changed = callback; return () => {}; } }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => null }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ onCloseRequested: async () => () => {}, setTitle: async () => {}, destroy: async () => {} }) }));
import App from './App';

const AUTOSAVE = 850;
let host: HTMLElement, unmount = async () => {};
const launch = async () => { ({ host, unmount } = await render(<App/>)); };
const relaunch = async () => { await unmount(); await launch(); };
const externalChange = async () => { disk.changed(); await wait(300); };
const submit = async () => { await act(async () => host.querySelector('form')!.requestSubmit()); await wait(); };
const banner = () => host.querySelector('.conflict-banner')?.textContent || '';
const tabs = () => host.querySelectorAll('.document-tab').length;

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('inkdive.projectRoot', '/docs');
  disk.unavailable = [];
  disk.files = { 'index.mdx': '# Home\n\nhello\n', 'b.mdx': '# B\n', 'c.mdx': '# C\n' };
});
afterEach(async () => { await unmount(); vi.restoreAllMocks(); });

it('autosaves edits', async () => {
  await launch();
  await typeAt(editorOf(host), 7, 'X');
  await wait(AUTOSAVE);
  expect(disk.files['index.mdx']).toBe('# Home\n\nXhello\n');
});
it('does not undo a git pull, or write the old version back', async () => {
  await launch();
  disk.files['index.mdx'] = '# Home\n\nhello from git\n';
  await externalChange();
  await act(async () => { editorOf(host).commands.undo(); });
  await wait(AUTOSAVE);
  expect(disk.files['index.mdx']).toBe('# Home\n\nhello from git\n');
});

async function deleteWhileEditing() {
  await launch();
  await typeAt(editorOf(host), 7, 'MINE');
  delete disk.files['index.mdx'];
  await wait(AUTOSAVE);
  expect(banner()).toContain('deleted or moved outside Inkdive');
}
it('can save a deleted page again', async () => {
  await deleteWhileEditing();
  await click(button(host, 'Save it again'));
  expect(disk.files['index.mdx']).toBe('# Home\n\nMINEhello\n');
  expect(banner()).toBe('');
});
it('can discard a deleted page', async () => {
  await deleteWhileEditing();
  await click(button(host, 'Discard edits'));
  expect(tabs()).toBe(0);
  await relaunch();
  expect(host.textContent).not.toContain('MINE');
});
it('keeps working on other pages while a deleted page is open', async () => {
  await deleteWhileEditing();
  await click(button(host, 'New page'));
  await submit();
  expect(disk.files).toHaveProperty('new-page.mdx');
});
it('brings back the draft of a deleted page after a restart', async () => {
  await deleteWhileEditing();
  await relaunch();
  expect(banner()).toContain('deleted or moved outside Inkdive');
  expect(editorOf(host).getText()).toContain('MINEhello');
});
it('settles by itself when a deleted page comes back', async () => {
  await deleteWhileEditing();
  disk.files['index.mdx'] = '# Home\n\nhello\n';
  await externalChange();
  await wait(AUTOSAVE);
  expect(banner()).toBe('');
  expect(disk.files['index.mdx']).toBe('# Home\n\nMINEhello\n');
});
it('still asks about a conflict after restarting twice', async () => {
  await launch();
  await typeAt(editorOf(host), 7, 'MINE');
  disk.files['index.mdx'] = '# Home\n\ntheirs\n';
  await wait(AUTOSAVE);
  for (let restart = 0; restart < 2; restart++) {
    await relaunch();
    await externalChange();
    await wait(AUTOSAVE);
    expect(banner()).toContain('changed on disk');
    expect(disk.files['index.mdx']).toBe('# Home\n\ntheirs\n');
  }
  await click(button(host, 'Keep my edits'));
  await wait(AUTOSAVE);
  expect(disk.files['index.mdx']).toBe('# Home\n\nMINEhello\n');
});
it('keeps running and saving when draft storage is full', async () => {
  await launch();
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === 'inkdive.drafts') throw new DOMException('full', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  await typeAt(editorOf(host), 7, 'X');
  expect(host.querySelector('.toast')?.textContent).toContain('no room left');
  await wait(AUTOSAVE);
  expect(disk.files['index.mdx']).toBe('# Home\n\nXhello\n');
});
it('completes a move while another open page is gone', async () => {
  await launch();
  await click(host.querySelector('[title="b.mdx"]'));
  await click(host.querySelector('[title="c.mdx"]'));
  delete disk.files['c.mdx'];
  await externalChange();
  await click(host.querySelector('[aria-label="Options for b.mdx"]'));
  await click(button(host, 'Rename'));
  const input = host.querySelector<HTMLInputElement>('.path-input-label input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'renamed.mdx');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await submit();
  await submit();
  expect(Object.keys(disk.files).sort()).toEqual(['index.mdx', 'renamed.mdx']);
  expect(host.querySelector('form')).toBeNull();
  expect(tabs()).toBe(3);
});
it('says when the last project is unavailable, remembers it, and can retry', async () => {
  disk.unavailable = ['/docs'];
  await launch();
  expect(host.querySelector('.toast')?.textContent).toContain('Could not open /docs');
  expect(localStorage.getItem('inkdive.projectRoot')).toBe('/docs');
  disk.unavailable = [];
  await click(button(host.querySelector('.toast')!, 'Try again'));
  expect(host.querySelector('.toast')).toBeNull();
  expect(host.querySelector('.sidebar-footer')?.textContent).toContain('docs');
});

it('may move its window, which the title bar needs',async()=>{
  const {permissions}=JSON.parse(await readFile('src-tauri/capabilities/default.json','utf8'));
  expect(permissions).toContain('core:window:allow-start-dragging');
});
