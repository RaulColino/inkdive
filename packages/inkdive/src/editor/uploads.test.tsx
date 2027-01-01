// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { InkdiveEditor, labelsEs } from '../index';
import type { EditorLabels, InkdiveEditorProps } from '../index';
import { button, click, editorOf, render, typeAt, wait } from '../test/dom';

const image = (name: string, type = 'image/png') => new File(['pixels'], name, { type });
/** Uploads that the test finishes by hand, in any order. */
function storage() {
  const sent: Array<{ file: File; done: (path: string) => void; fail: (error: Error) => void }> = [];
  return { sent, uploadImage: (file: File) => new Promise<string>((done, fail) => { sent.push({ file, done, fail }); }) };
}
let host: HTMLElement, unmount = async () => {}, log: string[] = [];
const source = () => log.filter(entry => entry.startsWith('text ')).at(-1)?.slice(5);
const counts = () => log.filter(entry => entry.startsWith('uploading ')).map(entry => Number(entry.slice(10)));
async function open(props: InkdiveEditorProps) {
  log = [];
  ({ host, unmount } = await render(<InkdiveEditor onChange={text => log.push('text ' + text)} onUploadsChange={pending => log.push('uploading ' + pending)} {...props}/>));
  return editorOf(host);
}
const settle = async (finish: () => void) => { await act(async () => finish()); await wait(); };
const clipboard = (files: File[], html = '', text = '') => ({ files, getData: (type: string) => type === 'text/html' ? html : type === 'text/plain' ? text : '' });
async function paste(files: File[], html = '', text = '') {
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: clipboard(files, html, text) });
  await act(async () => { editorOf(host).view.dom.dispatchEvent(event); });
  await wait();
  return event;
}
/** jsdom has no layout, so the test says which place in the page is under the pointer. */
async function drop(files: File[], pos: number) {
  const { view } = editorOf(host), event = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: clipboard(files), clientX: 10, clientY: 10 });
  const under = vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos, inside: -1, affinity: 0 });
  await act(async () => { view.dom.dispatchEvent(event); });
  under.mockRestore();
  await wait();
  return event;
}
async function choose(files: File[]) {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait();
}
const caret = (position: number) => act(async () => { editorOf(host).commands.setTextSelection(position); });
const placeholders = () => [...host.querySelectorAll('.ink-image-uploading')];
const alert = () => host.querySelector('[role=alert]')?.textContent;
/** The blocks of the page as people see them, with the placeholders between them. */
const lines = () => [...host.querySelector('.ink-prose')!.children].map(element => element.matches('.ink-image-uploading') ? '(uploading)' : element.querySelector('img, .ink-image-missing') ? '(image)' : element.textContent);
afterEach(async () => { await unmount(); vi.restoreAllMocks(); });

it('shows a placeholder for a pasted image, lets typing go on, and then writes the path that the upload returned', async () => {
  const { sent, uploadImage } = storage(), resolveImage = vi.fn((path: string) => 'https://cms.test/' + path);
  await open({ defaultValue: 'One.\n\nTwo.\n', uploadImage, resolveImage });
  await caret(3);
  const event = await paste([image('photo.png')]);
  expect(event.defaultPrevented).toBe(true);
  expect(sent.map(upload => upload.file.name)).toEqual(['photo.png']);
  expect(lines()).toEqual(['One.', '(uploading)', '', 'Two.']);
  expect([placeholders()[0].textContent, placeholders()[0].getAttribute('role')]).toEqual(['Uploading image…', 'status']);
  // The page's text does not change until the image is there.
  expect(log).toEqual(['uploading 1']);
  await typeAt(editorOf(host), 3, 'X');
  expect(source()).toBe('OnXe.\n\nTwo.\n');
  await settle(() => sent[0].done('media/1'));
  expect(source()).toBe('OnXe.\n\n![](media/1)\n\nTwo.\n');
  expect(placeholders()).toEqual([]);
  expect(resolveImage).toHaveBeenCalledWith('media/1');
  expect(host.querySelector<HTMLImageElement>('figure img')!.src).toBe('https://cms.test/media/1');
  // A host that waits for uploads has the text with the image before the count reaches zero.
  expect(log.slice(-2)).toEqual(['text OnXe.\n\n![](media/1)\n\nTwo.\n', 'uploading 0']);
  expect(alert()).toBeUndefined();
  // Typing went on where it was.
  expect(editorOf(host).state.selection.from).toBe(4);
});
it('takes the placeholder away and says why when an upload fails', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: 'One.\n', uploadImage });
  await paste([image('big.png')]);
  await settle(() => sent[0].fail(new Error('The file is larger than 8 MB.')));
  expect(placeholders()).toEqual([]);
  expect(alert()).toContain('Not uploaded. The file is larger than 8 MB.');
  expect(log).toEqual(['uploading 1', 'uploading 0']);
  await click(button(host, 'Dismiss'));
  expect(alert()).toBeUndefined();
  // The next try takes an old message away.
  await paste([image('big.png')]);
  await settle(() => sent[1].fail(new Error('No connection.')));
  expect(alert()).toContain('No connection.');
  await paste([image('small.png')]);
  expect(alert()).toBeUndefined();
  await settle(() => sent[2].done('media/2'));
  expect(source()).toBe('One.\n\n![](media/2)\n');
});
it('also counts an upload that throws or returns nothing as failed', async () => {
  let answer: () => Promise<string> = () => { throw new Error('Not signed in.'); };
  await open({ defaultValue: 'One.\n', uploadImage: () => answer() });
  await paste([image('a.png')]);
  expect([alert(), placeholders().length, source()]).toEqual(['Not uploaded. Not signed in.Dismiss', 0, undefined]);
  answer = async () => '';
  await paste([image('a.png')]);
  expect([alert(), placeholders().length, source()]).toEqual(['Not uploaded. The upload did not return a path.Dismiss', 0, undefined]);
  expect(counts().at(-1)).toBe(0);
});
it('says all of it in the language of the editor, also when that changes while an image uploads', async () => {
  const { sent, uploadImage } = storage();
  let speak: (labels?: EditorLabels) => void = () => {};
  function Page() { const [labels, setLabels] = useState<EditorLabels | undefined>(labelsEs); speak = setLabels; return <InkdiveEditor defaultValue={'Uno.\n'} uploadImage={uploadImage} labels={labels}/>; }
  ({ host, unmount } = await render(<Page/>));
  await paste([image('a.png')]);
  expect(placeholders()[0].textContent).toBe('Subiendo imagen…');
  await act(async () => speak(undefined)); await wait();
  expect(placeholders().map(element => element.textContent)).toEqual(['Uploading image…']);
  await act(async () => speak(labelsEs)); await wait();
  expect(placeholders().map(element => element.textContent)).toEqual(['Subiendo imagen…']);
  await settle(() => sent[0].fail(new Error('El archivo pesa más de 8 MB.')));
  expect(alert()).toBe('No se ha subido. El archivo pesa más de 8 MB.Cerrar');
  // A message that is on the page changes language with the rest.
  await act(async () => speak(undefined)); await wait();
  expect(alert()).toBe('Not uploaded. El archivo pesa más de 8 MB.Dismiss');
  await act(async () => speak(labelsEs)); await wait();
  await paste([image('b.png')]);
  await settle(() => sent[1].done(''));
  expect(alert()).toBe('No se ha subido. La subida no ha devuelto ninguna ruta.Cerrar');
  await paste([image('c.png')]);
  await act(async () => { editorOf(host).chain().selectAll().deleteSelection().run(); });
  await settle(() => sent[2].done('media/3'));
  expect(alert()).toBe('La imagen se ha subido, pero su lugar en la página ya no existe. Insértala de nuevo.Cerrar');
  await click(button(host, 'Cerrar'));
  expect(alert()).toBeUndefined();
});
it('uploads several images at once and keeps their order, whichever arrives first', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: 'One.\n\nTwo.\n', uploadImage });
  await caret(3);
  await paste([image('a.png'), image('b.jpg', 'image/jpeg'), image('c.webp', 'image/webp')]);
  expect(lines()).toEqual(['One.', '(uploading)', '(uploading)', '(uploading)', '', 'Two.']);
  await settle(() => sent[1].done('media/b'));
  expect(lines()).toEqual(['One.', '(uploading)', '(image)', '(uploading)', '', 'Two.']);
  await settle(() => sent[2].done('media/c'));
  await settle(() => sent[0].done('media/a'));
  expect(source()).toBe('One.\n\n![](media/a)\n\n![](media/b)\n\n![](media/c)\n\nTwo.\n');
  expect(counts()).toEqual([3, 2, 1, 0]);
});
it('puts an image on the empty line that the caret is on, or else below its block, and typing goes on below the image', async () => {
  const { sent, uploadImage } = storage(), editor = await open({ defaultValue: 'One.\n\nTwo.\n', uploadImage });
  const type = (text: string) => act(async () => editor.view.dispatch(editor.state.tr.insertText(text)));
  await caret(3);
  await paste([image('a.png')]);
  expect(lines()).toEqual(['One.', '(uploading)', '', 'Two.']);
  await type('After the first.');
  await act(async () => { editor.commands.splitBlock(); });
  await paste([image('b.png')]);
  expect(lines()).toEqual(['One.', '(uploading)', 'After the first.', '(uploading)', '', 'Two.']);
  await type('After the second.');
  await settle(() => sent[1].done('media/2'));
  await settle(() => sent[0].done('media/1'));
  expect(source()).toBe('One.\n\n![](media/1)\n\nAfter the first.\n\n![](media/2)\n\nAfter the second.\n\nTwo.\n');
  // An empty line that is already there below the block is used, and no second one is added.
  await caret(3);
  await paste([image('c.png')]);
  await caret(3);
  await paste([image('d.png')]);
  expect(lines()).toEqual(['One.', '(uploading)', '(uploading)', '', '(image)', 'After the first.', '(image)', 'After the second.', 'Two.']);
  // When that line has text by now, a new one is opened below the images that are still on their way.
  await type('Between.');
  await caret(3);
  await paste([image('e.png')]);
  expect(lines()).toEqual(['One.', '(uploading)', '(uploading)', '(uploading)', '', 'Between.', '(image)', 'After the first.', '(image)', 'After the second.', 'Two.']);
  for (const [index, upload] of sent.entries()) if (index > 1) await settle(() => upload.done('media/' + upload.file.name[0]));
  expect(source()).toBe('One.\n\n![](media/c)\n\n![](media/d)\n\n![](media/e)\n\nBetween.\n\n![](media/1)\n\nAfter the first.\n\n![](media/2)\n\nAfter the second.\n\nTwo.\n');
});
it('gives an image a line of its own, in the nearest block that can hold one', async () => {
  const { sent, uploadImage } = storage(), fence = '`'.repeat(3);
  const editor = await open({ defaultValue: `<Callout title="Title">\n  Body.\n</Callout>\n\n- Item\n\n${fence}js\ncode\n${fence}\n\n| A |\n| - |\n| 1 |\n`, uploadImage });
  const inside = (text: string) => { let found = -1; editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === text) found = pos + 1; }); return found; };
  for (const text of ['Title', 'Body.', 'Item', 'code']) {
    await caret(inside(text));
    await paste([image(text + '.png')]);
  }
  for (const upload of sent) await settle(() => upload.done('media/' + upload.file.name));
  const written = `<Callout title="Title">\n  Body.\n\n  ![](media/Body..png)\n</Callout>\n\n![](media/Title.png)\n\n- Item\n\n  ![](media/Item.png)\n\n${fence}js\ncode\n${fence}\n\n![](media/code.png)\n\n| A |\n| - |\n| 1 |\n`;
  expect(source()).toBe(written);
  // A table cell is one line of Markdown, so an image for a cell goes below the table: pasted, dropped, or on an empty cell.
  await caret(inside('1'));
  await paste([image('pasted.png')]);
  await drop([image('dropped.png')], inside('A'));
  await act(async () => { editor.chain().setTextSelection({ from: inside('1') - 1, to: inside('1') }).deleteSelection().run(); });
  await paste([image('empty.png')]);
  expect(lines().slice(-5)).toEqual(['A', '(uploading)', '(uploading)', '(uploading)', '']);
  for (const upload of sent.slice(4)) await settle(() => upload.done('media/' + upload.file.name));
  expect(source()).toBe(written.replace('| 1 |\n', '|   |\n\n![](media/pasted.png)\n\n![](media/dropped.png)\n\n![](media/empty.png)\n'));
});
it('uploads a dropped image above or below the block under the pointer', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: 'One.\n\nTwo.\n', uploadImage });
  const event = await drop([image('a.png'), new File(['text'], 'notes.txt', { type: 'text/plain' })], 11);
  expect(event.defaultPrevented).toBe(true);
  expect(sent.map(upload => upload.file.name)).toEqual(['a.png']);
  expect(lines()).toEqual(['One.', 'Two.', '(uploading)']);
  await drop([image('b.png')], 7);
  expect(lines()).toEqual(['One.', '(uploading)', 'Two.', '(uploading)']);
  await settle(() => sent[0].done('media/a'));
  await settle(() => sent[1].done('media/b'));
  expect(source()).toBe('One.\n\n![](media/b)\n\nTwo.\n\n![](media/a)\n');
  // A block of this page that is dragged is moved as before, even when the browser adds a file for it.
  const { view } = editorOf(host);
  view.dragging = { slice: view.state.doc.slice(0, 6), move: true };
  await drop([image('dragged.png')], 11);
  expect(sent).toHaveLength(2);
});
it('never puts a dropped image above frontmatter', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: '---\ntitle: x\n---\n\n# Title\n', uploadImage });
  await drop([image('a.png')], 0);
  await settle(() => sent[0].done('media/a'));
  expect(source()).toBe('---\ntitle: x\n---\n\n![](media/a)\n\n# Title\n');
});
it('asks for files with the toolbar, and uploads each one below the block with the caret', async () => {
  const { sent, uploadImage } = storage(), chooser = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  await open({ defaultValue: 'One.\n\nTwo.\n', uploadImage });
  await caret(3);
  await click(host.querySelector('[aria-label="Insert image"]'));
  expect(chooser).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[aria-label="Image URL"]')).toBeNull();
  expect(host.querySelector<HTMLInputElement>('input[type=file]')!.accept).toBe('image/*');
  await choose([image('a.png'), image('b.png')]);
  expect(lines()).toEqual(['One.', '(uploading)', '(uploading)', '', 'Two.']);
  // Nothing moves when the file chooser is closed without a file.
  await choose([]);
  expect(lines()).toEqual(['One.', '(uploading)', '(uploading)', '', 'Two.']);
  await settle(() => sent[0].done('media/a'));
  await settle(() => sent[1].done('media/b'));
  expect(source()).toBe('One.\n\n![](media/a)\n\n![](media/b)\n\nTwo.\n');
});
it('pastes text as text when a picture of it comes along, and uploads a copied image instead of linking to it', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: 'One.\n', uploadImage });
  await caret(5);
  await paste([image('cells.png')], '<table><tr><td>12</td></tr></table>', '12');
  expect(sent).toEqual([]);
  expect(source()).toContain('12');
  await paste([image('copied.png')], '<meta charset="utf-8"><img src="https://example.com/copied.png" alt="">', 'https://example.com/copied.png');
  expect(sent.map(upload => upload.file.name)).toEqual(['copied.png']);
  await settle(() => sent[0].done('media/1'));
  expect(source()).toContain('![](media/1)');
  expect(source()).not.toContain('example.com');
  // A file that is not an image is not for this editor.
  const event = await paste([new File(['%PDF'], 'guide.pdf', { type: 'application/pdf' })]);
  expect([sent.length, event.defaultPrevented]).toEqual([1, false]);
});
it('drops an image whose place was deleted, and says so', async () => {
  const { sent, uploadImage } = storage(), editor = await open({ defaultValue: 'One.\n\nTwo.\n', uploadImage });
  await caret(3);
  await paste([image('a.png')]);
  await act(async () => { editor.chain().selectAll().deleteSelection().run(); });
  await wait();
  expect([placeholders().length, counts().at(-1)]).toEqual([0, 0]);
  const before = source();
  await settle(() => sent[0].done('media/1'));
  expect(alert()).toContain('its place in the page is gone');
  expect(source()).toBe(before);
});
it('drops an image when the page is replaced by other text meanwhile', async () => {
  const { sent, uploadImage } = storage();
  let set: (value: string) => void = () => {}, current = '';
  function Field() { const [value, setValue] = useState('One.\n'); set = setValue; current = value; return <InkdiveEditor value={value} onChange={setValue} uploadImage={uploadImage}/>; }
  ({ host, unmount } = await render(<Field/>));
  await paste([image('a.png')]);
  expect(placeholders()).toHaveLength(1);
  await act(async () => set('Restored from an earlier copy.\n'));
  await wait();
  expect(placeholders()).toEqual([]);
  await settle(() => sent[0].done('media/1'));
  expect(current).toBe('Restored from an earlier copy.\n');
  expect(alert()).toContain('its place in the page is gone');
});
it('never writes over text that was edited in source view while an image was uploading', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: 'One.\n', uploadImage });
  const toSource = async () => { if (!button(host, 'MDX source')) await click(host.querySelector('[aria-label="More tools"]')); await click(button(host, 'MDX source')); };
  const edit = (text: string) => act(async () => {
    const area = host.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // While the source is only looked at, the image still arrives in it.
  await paste([image('a.png')]);
  await toSource();
  await settle(() => sent[0].done('media/1'));
  expect(host.querySelector('textarea')!.value).toBe('One.\n\n![](media/1)\n');
  await click(button(host, 'Visual editing'));
  await paste([image('b.png')]);
  await toSource();
  await edit('Rewritten by hand.\n');
  await settle(() => sent[1].done('media/2'));
  expect(host.querySelector('textarea')!.value).toBe('Rewritten by hand.\n');
  expect(source()).toBe('Rewritten by hand.\n');
  expect(alert()).toContain('its place in the page is gone');
  expect(counts().at(-1)).toBe(0);
});
it('reports no uploads once the editor is gone, and ignores an image that arrives later', async () => {
  const { sent, uploadImage } = storage();
  await open({ defaultValue: 'One.\n', uploadImage });
  await paste([image('a.png')]);
  await unmount();
  unmount = async () => {};
  expect(log).toEqual(['uploading 1', 'uploading 0']);
  await settle(() => sent[0].done('media/1'));
  expect(log).toEqual(['uploading 1', 'uploading 0']);
});
it('leaves inserting, pasting, and dropping as they were without a way to upload', async () => {
  const editor = await open({ defaultValue: 'One.\n' });
  expect(host.querySelector('input[type=file]')).toBeNull();
  const pasted = await paste([image('a.png')]), dropped = await drop([image('a.png')], 3);
  await wait(80);
  expect([pasted.defaultPrevented, dropped.defaultPrevented, placeholders().length, log]).toEqual([false, false, 0, []]);
  await click(host.querySelector('[aria-label="Insert image"]'));
  const address = document.querySelector<HTMLInputElement>('[aria-label="Image URL"]')!;
  expect(address).not.toBeNull();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(address, './a.png'); address.dispatchEvent(new Event('input', { bubbles: true })); });
  await click(button(document.body, 'Apply'));
  expect(source()).toContain('![](./a.png)');
  expect(editor.isDestroyed).toBe(false);
});
