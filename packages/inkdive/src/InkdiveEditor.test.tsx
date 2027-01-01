// @vitest-environment jsdom
import { act, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { withDiagramPng } from './engine';
import { InkdiveEditor } from './index';
import type { InkdiveEditorProps } from './index';
import { button, click, editorOf, render, typeAt, wait } from './test/dom';

let host: HTMLElement, unmount = async () => {};
const open = async (props: InkdiveEditorProps) => { ({ host, unmount } = await render(<InkdiveEditor {...props}/>)); };
const status = () => host.querySelector('.ink-status')?.textContent;
afterEach(async () => { await unmount(); vi.unstubAllGlobals(); });

it('renders on a server', () => {
  expect(renderToString(<InkdiveEditor defaultValue="# Hi"/>)).toContain('Loading');
});
it('reports the full MDX after an edit, with the rest unchanged', async () => {
  const onChange = vi.fn();
  await open({ defaultValue: '#  Odd  #\n\nText.\n\n<Unknown   x />\n', onChange });
  expect(onChange).not.toHaveBeenCalled();
  await typeAt(editorOf(host), 7, 'My ');
  expect(onChange.mock.lastCall![0]).toBe('#  Odd  #\n\nTMy ext.\n\n<Unknown   x />\n');
  expect(status()).toBeUndefined();
});
it('works as a controlled field without moving the caret', async () => {
  let set: (value: string) => void = () => {}, current = '';
  function Field() { const [value, setValue] = useState('One two.\n'); set = setValue; current = value; return <InkdiveEditor value={value} onChange={setValue}/>; }
  ({ host, unmount } = await render(<Field/>));
  await typeAt(editorOf(host), 4, 'XYZ');
  expect(current).toBe('OneXYZ two.\n');
  await act(async () => set('Replaced.\n')); await wait();
  expect(editorOf(host).getText()).toContain('Replaced.');
});
it('takes the picture of a diagram back as a new value, and keeps it in later edits', async () => {
  const fence = '`'.repeat(3);
  let set: (value: string) => void = () => {}, current = '';
  function Field() { const [value, setValue] = useState(`Text.\n\n${fence}drawio width=5\n<mxfile/>\n${fence}\n`); set = setValue; current = value; return <InkdiveEditor value={value} onChange={setValue}/>; }
  ({ host, unmount } = await render(<Field/>));
  await typeAt(editorOf(host), 5, '!');
  await act(async () => set(withDiagramPng(current, 0, 'media/1'))); await wait();
  expect(editorOf(host).state.selection.from).toBe(6);
  await typeAt(editorOf(host), 1, 'More ');
  expect(current).toBe(`More Text!.\n\n${fence}drawio png=media/1 width=5\n<mxfile/>\n${fence}\n`);
});
it('saves after a pause and with the keyboard, and shows errors', async () => {
  const saved: string[] = []; let fail = false;
  await open({ defaultValue: 'Text.\n', saveDelay: 60, onSave: async source => { if (fail) throw new Error('No connection.'); saved.push(source); } });
  await typeAt(editorOf(host), 1, 'A'); await wait(120);
  expect(saved).toEqual(['AText.\n']); expect(status()).toBe('Saved');
  fail = true; await typeAt(editorOf(host), 1, 'B'); await wait(120);
  expect(host.querySelector('[role=alert]')?.textContent).toContain('No connection.');
  fail = false; await click(button(host, 'Try again'));
  expect(saved.at(-1)).toBe('BAText.\n'); expect(host.querySelector('[role=alert]')).toBeNull();
  await typeAt(editorOf(host), 1, 'C');
  await act(async () => { editorOf(host).view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true })); }); await wait(5);
  expect(saved.at(-1)).toBe('CBAText.\n');
});
it('edits and inserts custom components', async () => {
  const onChange = vi.fn();
  await open({ defaultValue: '<Note title="T">\n  Hi.\n</Note>\n\nEnd\n', onChange, components: [{ name: 'Note', title: 'title', body: true, template: '<Note title="New">\n  Text.\n</Note>' }] });
  expect(host.querySelector('.ink-custom-name')?.textContent).toBe('Note');
  await click(host.querySelector('[aria-label="Insert block"]'));
  expect(button(host, 'Note')).toBeTruthy();
  const editor = editorOf(host); await act(async () => { editor.commands.setTextSelection(editor.state.doc.content.size - 1); });
  await click(button(host, 'Note'));
  expect(onChange.mock.lastCall![0]).toContain('<Note title="New">\n  Text.\n</Note>');
});
it('never submits a form around it', async () => {
  const submit = vi.fn((event: Event) => event.preventDefault());
  const form = document.body.appendChild(document.createElement('form')); form.addEventListener('submit', submit);
  await open({ defaultValue: '<Callout title="x">\n  y\n</Callout>\n\n```ts\na\n```\n\n{x}\n', onSave: () => {} });
  form.append(host);
  for (const element of host.querySelectorAll('button')) expect(element.type).toBe('button');
  expect(submit).not.toHaveBeenCalled(); form.remove();
});
it('explains when file sync is not there', async () => {
  vi.stubGlobal('EventSource', class { close() {} });
  vi.stubGlobal('fetch', async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  await open({ sync: { path: 'index.mdx' } });
  expect(host.textContent).toContain('only works with the dev server');
});
