// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { editorOf, render, typeAt, wait } from '../test/dom';
import { DocumentEditor } from './DocumentEditor';
import type { DocumentTab } from '../types';

const page = '# Title\n\nAlpha beta gamma.\n\nLast paragraph.\n';
const broken = '# Title\n\n<Callout>unfinished\n';
let tab: DocumentTab, update: (change: Partial<DocumentTab>) => Promise<void>, unmount = async () => {};
function Host({ source, mode }: { source: string; mode: DocumentTab['mode'] }) {
  const [value, setValue] = useState<DocumentTab>({ path: 'a.mdx', source, saved: source, mode, status: 'saved' });
  tab = value;
  update = async change => { await act(async () => setValue(v => ({ ...v, ...change }))); await wait(); };
  return <DocumentEditor document={value} active handleVisibility={{ hover: false, options: false, focused: false }}
    onMode={next => setValue(v => ({ ...v, mode: next }))} onChange={next => setValue(v => ({ ...v, source: next }))}/>;
}
async function open(source: string, mode: DocumentTab['mode'] = 'visual') {
  const view = await render(<Host source={source} mode={mode}/>);
  unmount = view.unmount;
  return view.host;
}
const undo = async (host: Element) => { await act(async () => { editorOf(host).commands.undo(); }); await wait(); };
afterEach(() => unmount());

it('undo cannot empty a page that was broken when opened and then fixed', async () => {
  const host = await open(broken, 'source');
  await update({ source: page });
  await update({ mode: 'visual' });
  await undo(host);
  expect(tab.source).toBe(page);
});
it('undo cannot bring back text that was replaced on disk', async () => {
  const host = await open(page), pulled = page + '\nPulled from git.\n';
  await typeAt(editorOf(host), 14, 'Q');
  await update({ source: pulled });
  await undo(host);
  expect(tab.source).toBe(pulled);
});
it('undo still works for typing, before and after a reload', async () => {
  const host = await open(page);
  await typeAt(editorOf(host), 14, 'Q');
  expect(tab.source).toContain('Alpha Qbeta');
  await undo(host);
  expect(tab.source).toBe(page);
  const pulled = page + '\nPulled from git.\n';
  await update({ source: pulled });
  await typeAt(editorOf(host), 14, 'Q');
  expect(tab.source).toContain('Alpha Qbeta');
  await undo(host);
  expect(tab.source).toBe(pulled);
});
it('keeps the caret in place on a page that was broken when opened', async () => {
  const host = await open(broken, 'source');
  await update({ source: page });
  await update({ mode: 'visual' });
  await typeAt(editorOf(host), 14, 'XYZ');
  expect(tab.source).toBe(page.replace('Alpha beta', 'Alpha XYZbeta'));
});
it('keeps the caret near its place when the file changes on disk', async () => {
  const host = await open(page);
  await act(async () => { editorOf(host).commands.setTextSelection(14); });
  await update({ source: page + '\nPulled from git.\n' });
  expect(editorOf(host).state.selection.from).toBe(14);
});
it('starts in the text, not on the frontmatter', async () => {
  const source = '---\ntitle: x\n---\n\nimport A from "./a";\n\n# Title\n', host = await open(source);
  expect(host.querySelector('.format-bar')).toBeNull();
  await act(async () => editorOf(host).view.dispatch(editorOf(host).state.tr.insertText('My ')));
  await wait();
  expect(tab.source).toBe(source.replace('# Title', '# My Title'));
});
it('offers only formatting that Markdown can store', async () => {
  const host = await open(page);
  await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
  await wait();
  const tools = [...host.querySelectorAll('.format-bar .tool-button')].map(b => b.getAttribute('aria-label')!);
  expect(tools.length).toBeGreaterThan(4);
  expect(tools.some(label => label.startsWith('Underline'))).toBe(false);
});
it('shows the language of a code block even when it is not in the list', async () => {
  const host = await open('```ts\nlet a;\n```\n');
  expect(host.querySelector('select')!.value).toBe('ts');
});
