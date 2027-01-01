// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { click, editorOf, render, typeAt, wait } from '../test/dom';
import { DocumentEditor } from './DocumentEditor';
import type { EditorDocument } from './DocumentEditor';
import { HandleFade } from './HandleFade';
import { defaultEngine } from '../engine';

const page = '# Title\n\nAlpha beta gamma.\n\nLast paragraph.\n';
const broken = '# Title\n\n<Callout>unfinished\n';
let tab: EditorDocument, update: (change: Partial<EditorDocument>) => Promise<void>, unmount = async () => {};
function Host({ source, mode }: { source: string; mode: EditorDocument['mode'] }) {
  const [value, setValue] = useState<EditorDocument>({ path: 'a.mdx', source, mode });
  tab = value;
  update = async change => { await act(async () => setValue(v => ({ ...v, ...change }))); await wait(); };
  return <DocumentEditor document={value} engine={defaultEngine} active handleVisibility={{ hover: false, options: false, focused: false }}
    onMode={next => setValue(v => ({ ...v, mode: next }))} onChange={next => setValue(v => ({ ...v, source: next }))}/>;
}
async function open(source: string, mode: EditorDocument['mode'] = 'visual') {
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
  expect(document.querySelector('.ink-format-bar')).toBeNull();
  await act(async () => editorOf(host).view.dispatch(editorOf(host).state.tr.insertText('My ')));
  await wait();
  expect(tab.source).toBe(source.replace('# Title', '# My Title'));
});
it('offers only formatting that Markdown can store', async () => {
  const host = await open(page);
  await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
  await wait();
  const tools = [...document.querySelectorAll('.ink-format-bar .ink-tool-button')].map(b => b.getAttribute('aria-label')!);
  expect(tools.length).toBeGreaterThan(4);
  expect(tools.some(label => label.startsWith('Underline'))).toBe(false);
});
it('keeps insert menus clear of the selected-text toolbar', async () => {
  const host = await open(page);
  await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
  expect(document.querySelector('[aria-label="Formatting"]')).not.toBeNull();
  await click(host.querySelector('[aria-label="Insert block"]'));
  expect(host.querySelector('[role="menu"]')?.textContent).toContain('Heading 1');
  expect(document.querySelector('[aria-label="Formatting"]')).toBeNull();
  await click(host.querySelector('[aria-label="Insert block"]'));
  expect(document.querySelector('[aria-label="Formatting"]')).not.toBeNull();
});
it('dismisses toolbar menus and the link editor with Escape without changing the page', async () => {
  const host = await open(page);
  const escape = async () => act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  for (const label of ['Insert block', 'List', 'More tools']) {
    await click(host.querySelector(`[aria-label="${label}"]`));
    expect(host.querySelector('.ink-editor-popover')).not.toBeNull();
    await escape();
    expect(host.querySelector('.ink-editor-popover')).toBeNull();
  }
  await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
  await click(document.querySelector('[aria-label="Link"]'));
  expect(document.querySelector('[aria-label="Link URL"]')).not.toBeNull();
  await escape();
  expect(document.querySelector('[aria-label="Link URL"]')).toBeNull();
  expect(tab.source).toBe(page);
});
it('shows the language of a code block even when it is not in the list', async () => {
  const host = await open('```ts\nlet a;\n```\n');
  expect(host.querySelector('select')!.value).toBe('ts');
});
it('round-trips backslashes and regexes in code blocks unchanged', async () => {
  const code = '```js\nconst re = /\\s+\\*foo\\_bar/g;\n```\n\nFirst.\n';
  const host = await open(code);
  await typeAt(editorOf(host), editorOf(host).state.doc.content.size - 1, '!');
  expect(tab.source).toContain('const re = /\\s+\\*foo\\_bar/g;');
});
it('shows the toolbar beside the selection, after the mouse is released', async () => {
  const host = await open(page), bar = () => document.querySelector('.ink-selection-popover .ink-format-bar');
  const dom = editorOf(host).view.dom, pointer = (type: string, target: EventTarget) => act(async () => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 })); });
  await pointer('pointerdown', dom);
  await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
  expect(bar()).toBeNull();
  await pointer('pointerup', window);
  expect(bar()).not.toBeNull();
  await act(async () => { editorOf(host).commands.setTextSelection(10); });
  expect(bar()).toBeNull();
});
it('fades the handle in again at each block, and out when none is hovered', async () => {
  let move: (at: number) => void = () => {};
  function Moving() { const [at, setAt] = useState(-1); move = setAt; return <HandleFade at={at}>x</HandleFade>; }
  const view = await render(<Moving/>), look = () => view.host.firstElementChild!.className;
  unmount = view.unmount;
  expect(look()).toBe('ink-handle-fade');
  for (const at of [3, 9]) {
    await act(async () => move(at));
    expect(look()).toContain('ink-start');
    await wait(60);
    expect(look()).toContain('ink-is-visible');
  }
  await act(async () => move(-1));
  expect(look()).toBe('ink-handle-fade');
});
it('blocks unsafe URL schemes and blank images while allowing safe URLs', async () => {
  const host = await open(page);
  const fill = (field: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const apply = async () => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('.ink-url-popover button')].find(el => el.textContent === 'Apply')!;
    await click(button);
  };

  // Blank/whitespace image URL inserts nothing.
  await click(host.querySelector('[aria-label="Insert image"]'));
  await fill(document.querySelector<HTMLInputElement>('[aria-label="Image URL"]')!, '   ');
  await apply();
  expect(tab.source).toBe(page);

  // Unsafe schemes are rejected for both images and links.
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'vbscript:msgbox(1)', 'data:text/html,<script>alert(1)</script>']) {
    await click(host.querySelector('[aria-label="Insert image"]'));
    await fill(document.querySelector<HTMLInputElement>('[aria-label="Image URL"]')!, bad);
    await apply();
    expect(tab.source, bad).toBe(page);

    await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
    await click(document.querySelector('[aria-label="Link"]'));
    await fill(document.querySelector<HTMLInputElement>('[aria-label="Link URL"]')!, bad);
    await apply();
    expect(tab.source, bad).toBe(page);
  }

  // Safe image data URL and safe links still work.
  await click(host.querySelector('[aria-label="Insert image"]'));
  await fill(document.querySelector<HTMLInputElement>('[aria-label="Image URL"]')!, 'data:image/png;base64,AA==');
  await apply();
  expect(tab.source).toContain('![](data:image/png;base64,AA==)');

  await act(async () => { editorOf(host).commands.setTextSelection({ from: 10, to: 14 }); });
  await click(document.querySelector('[aria-label="Link"]'));
  await fill(document.querySelector<HTMLInputElement>('[aria-label="Link URL"]')!, 'https://example.com');
  await apply();
  expect(tab.source).toContain('https://example.com');

  await act(async () => { editorOf(host).commands.setTextSelection({ from: 16, to: 20 }); });
  await click(document.querySelector('[aria-label="Link"]'));
  await fill(document.querySelector<HTMLInputElement>('[aria-label="Link URL"]')!, './guide.mdx');
  await apply();
  expect(tab.source).toContain('./guide.mdx');
});
