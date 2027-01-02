// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { button, click, editorOf, render, typeAt, wait } from '../packages/inkdive/src/test/dom';

const disk = vi.hoisted(() => ({ files: {} as Record<string, string>, unavailable: [] as string[], revealed: [] as string[], changed: () => {} }));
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
      case 'show_in_finder': need(args.path); disk.revealed.push(args.path); return;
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
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '0.2.0' }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn(async () => null) }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn(async () => {}) }));
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { bridge } from './lib/bridge';
import * as pdf from './lib/pdf';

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
  disk.revealed = [];
  disk.files = { 'index.mdx': '# Home\n\nhello\n', 'b.mdx': '# B\n', 'c.mdx': '# C\n' };
});
afterEach(async () => { await unmount(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('keeps Tab navigation inside file and search dialogs and restores the opener', async () => {
  await launch();
  const key = async (target: EventTarget, shiftKey = false) => act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
  });
  for (const label of ['New page', 'Search']) {
    const opener = button(host.querySelector('.workspace-actions')!, label)!;
    opener.focus();
    await click(opener);
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.contains(document.activeElement)).toBe(true);
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'));
    const first = controls[0], last = controls.at(-1)!;
    first.focus();
    await key(first, true);
    expect(document.activeElement).toBe(last);
    await key(last);
    expect(document.activeElement).toBe(first);
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  }
});

it('resizes the sidebar by dragging, limits its width, and remembers the choice', async () => {
  await launch();
  const handle = host.querySelector<HTMLElement>('[aria-label="Resize sidebar"]')!;
  Object.assign(handle, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
  const pointer = async (type: string, x: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, button: 0 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    await act(async () => handle.dispatchEvent(event));
  };
  await pointer('pointerdown', 288);
  await pointer('pointermove', 388);
  expect(handle.getAttribute('aria-valuenow')).toBe('388');
  expect(document.body.classList.contains('sidebar-resizing')).toBe(true);
  await pointer('pointermove', 2000);
  expect(handle.getAttribute('aria-valuenow')).toBe(handle.getAttribute('aria-valuemax'));
  await pointer('pointermove', 388);
  await pointer('pointerup', 388);
  expect(document.body.classList.contains('sidebar-resizing')).toBe(false);
  await relaunch();
  expect(host.querySelector('[aria-label="Resize sidebar"]')?.getAttribute('aria-valuenow')).toBe('388');
  expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('Home');
});

it('supports resizing the sidebar with the keyboard and resetting its width', async () => {
  await launch();
  const handle = host.querySelector<HTMLElement>('[aria-label="Resize sidebar"]')!;
  const key = async (key: string) => act(async () => handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await key('ArrowRight');
  expect(handle.getAttribute('aria-valuenow')).toBe('298');
  await key('Home');
  await key('ArrowLeft');
  expect(handle.getAttribute('aria-valuenow')).toBe('240');
  await key('End');
  expect(handle.getAttribute('aria-valuenow')).toBe(handle.getAttribute('aria-valuemax'));
  await act(async () => handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  expect(handle.getAttribute('aria-valuenow')).toBe('288');
});

it('keeps the editor available on phones and closes navigation after opening a page', async () => {
  const viewport = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', () => viewport);
  await launch();
  const sidebar = host.querySelector('#workspace-sidebar')!, main = host.querySelector('main')!;
  const toggle = host.querySelector<HTMLButtonElement>('[aria-controls="workspace-sidebar"]')!;
  expect(sidebar.hasAttribute('inert')).toBe(true);
  expect(main.hasAttribute('inert')).toBe(false);
  await click(toggle);
  expect(sidebar.getAttribute('aria-modal')).toBe('true');
  expect(main.hasAttribute('inert')).toBe(true);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Close sidebar');
  await click(sidebar.querySelector('[title="b.mdx"]'));
  expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('B');
  expect(sidebar.hasAttribute('inert')).toBe(true);
  expect(main.hasAttribute('inert')).toBe(false);
  expect(document.activeElement).toBe(toggle);
  await click(toggle);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  await wait();
  expect(sidebar.hasAttribute('inert')).toBe(true);
  expect(document.activeElement).toBe(toggle);
  await click(toggle);
  await click(sidebar.querySelector('[aria-label="Options for b.mdx"]'));
  await click(button(sidebar.querySelector('.context-menu')!, 'Rename'));
  expect(host.querySelector('[role="dialog"][aria-label="Rename or move"]')).not.toBeNull();
  expect(sidebar.hasAttribute('inert')).toBe(true);
  expect(main.hasAttribute('inert')).toBe(false);
});

it('adapts navigation when crossing between desktop and phone widths without closing pages', async () => {
  const viewport = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => viewport);
  await launch();
  const sidebar = host.querySelector('#workspace-sidebar')!;
  expect(sidebar.hasAttribute('inert')).toBe(false);
  const resize = async (matches: boolean) => {
    await act(async () => { viewport.matches = matches; viewport.dispatchEvent(new Event('change')); });
  };
  await resize(true);
  expect(sidebar.hasAttribute('inert')).toBe(true);
  expect(tabs()).toBe(1);
  await click(host.querySelector('[aria-controls="workspace-sidebar"]'));
  const last = sidebar.querySelector<HTMLButtonElement>('[aria-label="Workspace options"]')!;
  last.focus();
  await act(async () => last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Close sidebar');
  await resize(false);
  expect(sidebar.hasAttribute('inert')).toBe(false);
  expect(sidebar.getAttribute('aria-modal')).toBeNull();
  expect(host.querySelector('main')?.hasAttribute('inert')).toBe(false);
  expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('Home');
});

it('reveals the selected file from the sidebar and the current page from page options', async () => {
  await launch();
  await click(host.querySelector('[aria-label="Options for b.mdx"]'));
  await click(button(host.querySelector('.context-menu')!, 'Show in Finder'));
  expect(disk.revealed).toEqual(['b.mdx']);
  expect(host.querySelector('.context-menu')).toBeNull();
  expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('Home');
  await click(host.querySelector('[aria-label="Page options"]'));
  await click(button(host.querySelector('.context-menu')!, 'Show in Finder'));
  expect(disk.revealed).toEqual(['b.mdx', 'index.mdx']);
});

it('reports when a file disappears before showing it in Finder', async () => {
  await launch();
  await click(host.querySelector('[aria-label="Options for b.mdx"]'));
  delete disk.files['b.mdx'];
  await click(button(host.querySelector('.context-menu')!, 'Show in Finder'));
  expect(disk.revealed).toEqual([]);
  expect(host.querySelector('[role=status]')?.textContent).toContain('Could not show in Finder. This item no longer exists on disk.');
  expect(host.querySelector('.context-menu')).toBeNull();
});

it('autosaves edits', async () => {
  await launch();
  await typeAt(editorOf(host), 7, 'X');
  await wait(AUTOSAVE);
  expect(disk.files['index.mdx']).toBe('# Home\n\nXhello\n');
});
it('downloads the current edits before autosave and prevents duplicate exports', async () => {
  let finish!: (pdf: Blob) => void;
  const create = vi.spyOn(pdf, 'createPdf').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const download = vi.spyOn(bridge, 'downloadPdf').mockResolvedValue(true);
  await launch();
  await typeAt(editorOf(host), 7, 'Latest ');
  const control = host.querySelector<HTMLButtonElement>('[aria-label="Download PDF"]')!;
  await click(control);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ source: '# Home\n\nLatest hello\n' }));
  expect(control.disabled).toBe(true);
  await click(control);
  expect(create).toHaveBeenCalledTimes(1);
  const file = new Blob(['%PDF-test']);
  await act(async () => { finish(file); });
  expect(download).toHaveBeenCalledWith('index.pdf', file);
  expect(control.disabled).toBe(false);
  expect(host.querySelector('[role=status]')?.textContent).toContain('PDF saved.');
});
it('allows cancelling PDF export and retrying a failed export', async () => {
  const create = vi.spyOn(pdf, 'createPdf').mockRejectedValueOnce(new Error('Diagram unavailable.')).mockResolvedValue(new Blob());
  const download = vi.spyOn(bridge, 'downloadPdf').mockResolvedValue(false);
  await launch();
  const control = host.querySelector<HTMLButtonElement>('[aria-label="Download PDF"]')!;
  await click(control);
  expect(host.querySelector('[role=status]')?.textContent).toContain('Could not download PDF. Diagram unavailable.');
  expect(control.disabled).toBe(false);
  await click(host.querySelector('[aria-label="Dismiss"]'));
  await click(control);
  expect(create).toHaveBeenCalledTimes(2);
  expect(download).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role=status]')).toBeNull();
  expect(control.disabled).toBe(false);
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

it('may move its window, check updates, and restart after updating',async()=>{
  const {permissions}=JSON.parse(await readFile('src-tauri/capabilities/default.json','utf8'));
  expect(permissions).toContain('core:window:allow-start-dragging');
  expect(permissions).toContain('updater:default');
  expect(permissions).toContain('process:allow-restart');
});

it('shows update controls in Editor settings and workspace options', async () => {
  await launch();
  await click(host.querySelector('[aria-label="Workspace options"]'));
  expect(button(host.querySelector('.context-menu')!, 'Check for updates')).toBeTruthy();
  await click(button(host.querySelector('.context-menu')!, 'Check for updates'));
  await wait(20);
  const dialog = host.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('Updates · Inkdive 0.2.0');
  expect(dialog.textContent).toContain('Inkdive is up to date.');
  expect(button(dialog, 'Check again')).toBeTruthy();
});

it('catches app crashes in AppErrorBoundary and recovers', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  let fail = true;
  function Broken() {
    if (fail) throw new Error('Crash details');
    return <p>Healthy</p>;
  }
  await unmount();
  ({ host, unmount } = await render(
    <AppErrorBoundary onReset={() => { fail = false; }}>
      <Broken/>
    </AppErrorBoundary>,
  ));
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Something went wrong');
  expect(host.querySelector('[role=alert]')?.textContent).toContain('drafts are kept');
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Crash details');
  await click(button(host, 'Reload Inkdive'));
  expect(host.textContent).toContain('Healthy');
  consoleError.mockRestore();
});

it('falls back to sample docs when stored demo JSON is corrupted', async () => {
  const original = localStorage.getItem('inkdive.demo');
  localStorage.setItem('inkdive.demo', '{not valid json');
  vi.resetModules();
  const fresh = await import('./lib/bridge');
  const entries = await fresh.bridge.list();
  expect(entries.length).toBeGreaterThan(0);
  if (original === null) localStorage.removeItem('inkdive.demo');
  else localStorage.setItem('inkdive.demo', original);
});
