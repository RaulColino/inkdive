// @vitest-environment jsdom
import { act, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';
import { parse, withDiagramPng } from './engine';
import { defaultLabels, InkdiveEditor } from './index';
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
  // A new value is the host's own text. If it changes a drawing, the picture is the host's to change too.
  const replaced = current.replace('<mxfile/>', '<mxfile><diagram/></mxfile>');
  await act(async () => set(replaced)); await wait();
  await typeAt(editorOf(host), 1, 'And ');
  expect(current).toBe('And ' + replaced);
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
const popover = () => document.querySelector('.ink-url-popover');
const imageFields = async () => { await click(host.querySelector('[aria-label="Insert image"]')); return popover()!.querySelectorAll('input'); };
const fill = (field: HTMLInputElement, text: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text); field.dispatchEvent(new Event('input', { bubbles: true })); });
const press = async (field: HTMLInputElement, init: KeyboardEventInit) => { const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }); await act(async () => { field.dispatchEvent(event); }); return event; };
it('saves an image with its description, which survives being opened again', async () => {
  const insert = async (description: string) => {
    const onSave = vi.fn();
    await unmount(); await open({ onSave, saveDelay: 20 });
    const [address, field] = await imageFields();
    await fill(address, './a.png'); await fill(field, description);
    await click(button(popover()!, 'Apply')); await wait(60);
    expect(popover()).toBeNull();
    return onSave.mock.lastCall![0] as string;
  };
  expect(await insert(' A red button ')).toBe('![A red button](./a.png)\n');
  expect(await insert('')).toBe('![](./a.png)\n');
  expect(await insert('a ] b')).toBe('![a \\] b](./a.png)\n');
  const description = 'The [red] "Save" button: ] [link](x) {value} <Callout> *now* `x` \\ ñ', source = await insert(description);
  expect(parse(source).doc.content).toMatchObject([{ content: [{ type: 'image', attrs: { src: './a.png', alt: description } }] }]);
  await unmount(); await open({ defaultValue: source });
  expect(host.querySelector<HTMLImageElement>('.ink-image-block img')!.alt).toBe(description);
});
it('fills in an image with the keyboard, and says who the description is for', async () => {
  const onChange = vi.fn();
  await open({ defaultValue: '', onChange });
  for (const used of [0, 1]) {
    let fields = await imageFields();
    expect(document.activeElement).toBe(fields[0]);
    expect(fields[1].labels![0].textContent).toContain('Description');
    expect(document.getElementById(fields[1].getAttribute('aria-describedby')!)!.textContent).toBe('For people who cannot see the image. Optional.');
    // The browser moves from field to field in the order of the page, unless something stops the Tab key.
    expect([...popover()!.querySelectorAll('input,button')].slice(0, 2)).toEqual([...fields]);
    expect((await press(fields[used], { key: 'Tab' })).defaultPrevented).toBe(false);
    await fill(fields[1], 'Left behind');
    // Enter also accepts a word that is being composed, as in Japanese.
    await press(fields[used], { key: 'Enter', isComposing: true });
    expect(popover()).not.toBeNull();
    await press(fields[used], { key: 'Escape' });
    expect(popover()).toBeNull(); expect(onChange).toHaveBeenCalledTimes(used);
    fields = await imageFields();
    expect(fields[1].value).toBe('');
    await fill(fields[0], `./${used}.png`); await fill(fields[1], 'New'); await press(fields[used], { key: 'Enter' }); await wait();
    expect(popover()).toBeNull(); expect(onChange.mock.lastCall![0]).toContain(`![New](./${used}.png)`);
  }
});
it('asks only for the address of a link', async () => {
  await open({ defaultValue: 'Some text.\n' });
  await act(async () => { editorOf(host).commands.setTextSelection({ from: 1, to: 5 }); }); await wait();
  await click(document.querySelector('[aria-label="Link"]'));
  expect(popover()!.className).toBe('ink-editor-popover ink-url-popover');
  expect(popover()!.querySelectorAll('input')).toHaveLength(1);
  expect(popover()!.textContent).toBe('Link destinationApply');
});
it('explains when file sync is not there', async () => {
  vi.stubGlobal('EventSource', class { close() {} });
  vi.stubGlobal('fetch', async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  await open({ sync: { path: 'index.mdx' } });
  expect(host.textContent).toContain('only works with the dev server');
});
it('catches render errors in ErrorBoundary and recovers on reload', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  let fail = true;
  function Boom() {
    if (fail) throw new Error('boom');
    return <div className="recovered">ok</div>;
  }
  await unmount();
  ({ host, unmount } = await render(
    <ErrorBoundary theme="auto" labels={defaultLabels}>
      <Boom/>
    </ErrorBoundary>,
  ));
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Something went wrong in the editor.');
  expect(host.querySelector('[role=alert]')?.textContent).toContain('boom');
  expect(host.querySelector('button')?.type).toBe('button');
  fail = false;
  await click(button(host, 'Reload editor'));
  expect(host.querySelector('.recovered')?.textContent).toBe('ok');
  consoleError.mockRestore();
});
it('warns before leaving while an image upload is pending even with nothing unsaved', async () => {
  let finishUpload!: (path: string) => void;
  await open({
    defaultValue: 'Hi.\n',
    uploadImage: () => new Promise<string>(resolve => { finishUpload = resolve; }),
  });
  const clipboardData = { files: [new File(['1'], 'a.png', { type: 'image/png' })], getData: () => '' };
  await act(async () => {
    editorOf(host).view.dom.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData }));
  });
  await wait();
  const pendingEvent = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(pendingEvent);
  expect(pendingEvent.defaultPrevented).toBe(true);

  await act(async () => { finishUpload('./a.png'); });
  await wait();
  const doneEvent = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(doneEvent);
  expect(doneEvent.defaultPrevented).toBe(false);
});
