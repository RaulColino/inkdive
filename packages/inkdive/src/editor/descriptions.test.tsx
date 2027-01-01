// @vitest-environment jsdom
import { act } from 'react';
import type { JSONContent } from '@tiptap/core';
import { afterEach, expect, it, vi } from 'vitest';
import { parse } from '../engine';
import { InkdiveEditor, labelsEs } from '../index';
import type { InkdiveEditorProps } from '../index';
import { editorOf, render, wait } from '../test/dom';

let host: HTMLElement, unmount = async () => {}, texts: string[] = [];
async function open(props: InkdiveEditorProps) {
  await unmount();
  texts = [];
  ({ host, unmount } = await render(<InkdiveEditor onChange={text => texts.push(text)} {...props}/>));
  return editorOf(host);
}
/** The text that the host has now. */
const source = () => texts.at(-1);
const fields = () => [...host.querySelectorAll<HTMLTextAreaElement>('.ink-image-block textarea')];
const hintOf = (field: Element) => field.closest('.ink-description')!.querySelector('.ink-description-hint')?.textContent;
const warningOf = (field: Element) => !!field.closest('.ink-description')!.querySelector('svg');
/** What a keyboard does: the field has the new text and the caret, and then it says so. */
const type = (field: HTMLTextAreaElement, text: string, caret = text.length) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
  field.setSelectionRange(caret, caret);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
async function press(element: Element, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  await act(async () => { element.dispatchEvent(event); });
  await wait();
  return event;
}
const images = (node: JSONContent): JSONContent[] => node.type === 'image' ? [node] : (node.content || []).flatMap(images);
/** The blocks at the top of the page, as people see them. */
const lines = (doc: JSONContent) => doc.content!.map(block => block.type === 'paragraph' ? (block.content || []).map(part => part.type === 'image' ? '(image)' : part.text).join('') : block.type);
afterEach(async () => { await unmount(); unmount = async () => {}; vi.restoreAllMocks(); });

it('shows the description of an image in a field below it, and the page has what is typed at once', async () => {
  const editor = await open({ defaultValue: 'Intro.\n\n![](media/1)\n\n![Logo](media/2)\n' }), [field, other] = fields();
  expect([field.value, other.value, field.getAttribute('aria-label'), field.tagName]).toEqual(['', 'Logo', 'Description', 'TEXTAREA']);
  // The fields follow their images, so the Tab key reaches them in the order of the page.
  expect([...host.querySelectorAll('.ink-image-block')].map(figure => [...figure.querySelectorAll('img, textarea')].map(element => element.tagName))).toEqual([['IMG', 'TEXTAREA'], ['IMG', 'TEXTAREA']]);
  expect([field.tabIndex, field.disabled, field.readOnly]).toEqual([0, false, false]);
  const caret = editor.state.selection.from;
  field.focus();
  for (const text of ['E', 'Es', 'Esquema de tablas']) await type(field, text);
  // Nothing waited for the field to lose the keyboard.
  expect(texts).toEqual(['Intro.\n\n![E](media/1)\n\n![Logo](media/2)\n', 'Intro.\n\n![Es](media/1)\n\n![Logo](media/2)\n', 'Intro.\n\n![Esquema de tablas](media/1)\n\n![Logo](media/2)\n']);
  expect(document.activeElement).toBe(field);
  // It is still the same field, and the caret of the page did not move.
  expect(fields()).toEqual([field, other]);
  expect(editor.state.selection.from).toBe(caret);
  expect(host.querySelector<HTMLImageElement>('.ink-image-block img')!.alt).toBe('Esquema de tablas');
});
it('says in words that an image has no description, until it has one', async () => {
  await open({ defaultValue: '![](media/1)\n\n![Logo](media/2)\n' });
  const [field, described] = fields();
  expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe('Describe this image for people who cannot see it.');
  // A warning sign stands next to the words, so the warning does not depend on a color.
  expect([hintOf(field), warningOf(field)]).toEqual(['Describe this image for people who cannot see it.', true]);
  expect([hintOf(described), warningOf(described), described.getAttribute('aria-describedby')]).toEqual([undefined, false, null]);
  await type(field, 'A');
  expect([hintOf(field), warningOf(field), field.getAttribute('aria-describedby')]).toEqual([undefined, false, null]);
  // Spaces describe nothing.
  await type(field, '  ');
  expect([hintOf(field), warningOf(field)]).toEqual(['Describe this image for people who cannot see it.', true]);
  await type(described, '');
  expect(warningOf(described)).toBe(true);
  expect(source()).toBe('![  ](media/1)\n\n![](media/2)\n');
  await open({ defaultValue: '![](media/1)\n', labels: labelsEs });
  expect([fields()[0].getAttribute('aria-label'), hintOf(fields()[0])]).toEqual(['Descripción', 'Describe esta imagen para quienes no pueden verla.']);
});
it('describes images in lists, quotes, components, tables, headings, sentences, and links', async () => {
  await open({ defaultValue: '- ![](a.png)\n\n> ![](b.png)\n\n<Callout title="T">\n  ![](c.png)\n</Callout>\n\n| A |\n| - |\n| ![](d.png) |\n\n## ![](e.png)\n\nBefore ![](f.png) after.\n\n[![](g.png "Title")](https://example.com)\n' });
  expect(fields()).toHaveLength(7);
  for (let index = 0; index < 7; index++) await type(fields()[index], 'Nº ' + (index + 1));
  expect(source()).toBe('- ![Nº 1](a.png)\n\n> ![Nº 2](b.png)\n\n<Callout title="T">\n  ![Nº 3](c.png)\n</Callout>\n\n| A |\n| - |\n| ![Nº 4](d.png) |\n\n## ![Nº 5](e.png)\n\nBefore ![Nº 6](f.png) after.\n\n[![Nº 7](g.png "Title")](https://example.com)\n');
});
it('goes on below the image with Enter, and never breaks the line of a description', async () => {
  const editor = await open({ defaultValue: '![](a.png)\n\nText.\n' }), [field] = fields();
  field.focus();
  await type(field, 'One');
  const enter = await press(field, { key: 'Enter' });
  expect([enter.defaultPrevented, field.value, document.activeElement === editor.view.dom]).toEqual([true, 'One', true]);
  // A new line between the image and the text, with the caret on it.
  expect([lines(editor.getJSON()), editor.state.selection.$from.index(0), editor.state.selection.empty]).toEqual([['(image)', '', 'Text.'], 1, true]);
  await act(async () => editor.view.dispatch(editor.state.tr.insertText('Below.')));
  expect(source()).toBe('![One](a.png)\n\nBelow.\n\nText.\n');
  // An empty line that is there already is used: the caret goes to it, and no second one appears.
  await act(async () => { editor.commands.deleteRange({ from: 4, to: 10 }); });
  await act(async () => { editor.commands.setTextSelection(editor.state.doc.content.size - 1); });
  expect([lines(editor.getJSON()), editor.state.selection.$from.index(0)]).toEqual([['(image)', '', 'Text.'], 2]);
  field.focus();
  await press(field, { key: 'Enter', shiftKey: true });
  expect([lines(editor.getJSON()), editor.state.selection.$from.index(0), document.activeElement === editor.view.dom]).toEqual([['(image)', '', 'Text.'], 1, true]);
  // A line break that is pasted becomes a space.
  await type(field, 'One\ntwo\r\n  three');
  expect([field.value, source()]).toEqual(['One two three', '![One two three](a.png)\n\nText.\n']);
});
it('leaves Enter to a word that is being composed', async () => {
  const editor = await open({ defaultValue: '![](a.png)\n' }), [field] = fields();
  field.focus();
  await act(async () => { field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); });
  await type(field, 'にほ');
  // The page has the word while it is composed, so a host that publishes now has it too.
  expect(source()).toBe('![にほ](a.png)\n');
  for (const init of [{ key: 'Enter', isComposing: true }, { key: 'Enter', keyCode: 229 }]) {
    const enter = await press(field, init);
    expect([enter.defaultPrevented, document.activeElement === field, editor.state.doc.childCount]).toEqual([false, true, 1]);
  }
  await type(field, '日本');
  await act(async () => { field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '日本' })); });
  expect([field.value, source()]).toEqual(['日本', '![日本](a.png)\n']);
  expect((await press(field, { key: 'Enter' })).defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(editor.view.dom);
});
it('puts the caret after an image that has text behind it, and opens a line where an upload would', async () => {
  let editor = await open({ defaultValue: 'Before ![](f.png) after.\n' });
  fields()[0].focus();
  await press(fields()[0], { key: 'Enter' });
  expect([editor.state.doc.childCount, editor.state.selection.$from.nodeBefore?.type.name, editor.state.selection.$from.nodeAfter?.text]).toEqual([1, 'image', ' after.']);
  // In a list item, a quote, and a component, the line is inside. Below a table, as a cell is one line of Markdown.
  editor = await open({ defaultValue: '- ![](a.png)\n- Next\n\n> ![](b.png)\n\n<Callout title="T">\n  ![](c.png)\n</Callout>\n\n| A |\n| - |\n| ![](d.png) |\n\n![](e.png)\n' });
  for (let index = 0; index < 5; index++) {
    fields()[index].focus();
    await press(fields()[index], { key: 'Enter' });
    await act(async () => editor.view.dispatch(editor.state.tr.insertText('Line ' + (index + 1))));
  }
  expect(source()).toBe('- ![](a.png)\n\n  Line 1\n- Next\n\n> ![](b.png)\n>\n> Line 2\n\n<Callout title="T">\n  ![](c.png)\n\n  Line 3\n</Callout>\n\n| A |\n| - |\n| ![](d.png) |\n\nLine 4\n\n![](e.png)\n\nLine 5\n');
});
it('keeps the caret where it is while someone types in the middle of a description', async () => {
  await open({ defaultValue: '![AB](a.png)\n' });
  const [field] = fields();
  field.focus();
  await type(field, 'AXB', 2);
  expect([field.value, field.selectionStart, field.selectionEnd, source()]).toEqual(['AXB', 2, 2, '![AXB](a.png)\n']);
  await type(field, 'AXYB', 3);
  await wait();
  expect([field.value, field.selectionStart, fields()[0] === field]).toEqual(['AXYB', 3, true]);
});
it('undoes a burst of typing in one step, from the field and from the page', async () => {
  const original = 'Intro.\n\n![](a.png)\n', described = 'Intro.\n\n![Una tabla](a.png)\n';
  const editor = await open({ defaultValue: original }), [field] = fields();
  field.focus();
  for (const text of ['U', 'Un', 'Una', 'Una ', 'Una tabla']) await type(field, text);
  expect(source()).toBe(described);
  // With the keyboard in the field, the keys for undo and redo are those of the page: there is one history.
  const undo = await press(field, { key: 'z', metaKey: true });
  expect([undo.defaultPrevented, source(), field.value]).toEqual([true, original, '']);
  expect([fields()[0] === field, document.activeElement === field]).toEqual([true, true]);
  await press(field, { key: 'z', metaKey: true, shiftKey: true });
  expect([source(), field.value]).toEqual([described, 'Una tabla']);
  await press(field, { key: 'z', ctrlKey: true });
  expect([source(), field.value]).toEqual([original, '']);
  await press(field, { key: 'y', ctrlKey: true });
  expect([source(), field.value]).toEqual([described, 'Una tabla']);
  // With the keyboard in the page, the field shows what undo and redo bring back.
  await act(async () => { editor.commands.undo(); });
  expect([source(), field.value]).toEqual([original, '']);
  await act(async () => { editor.commands.redo(); });
  expect([source(), field.value]).toEqual([described, 'Una tabla']);
  // After a pause, typing is a step of its own.
  await wait(600);
  await type(field, 'Una tabla de usuarios');
  await act(async () => { editor.commands.undo(); });
  expect([source(), field.value]).toEqual([described, 'Una tabla']);
  await act(async () => { editor.commands.undo(); });
  expect([source(), field.value, document.activeElement === field]).toEqual([original, '', true]);
});
it('gives the keyboard back to the page when undo takes the image away', async () => {
  const editor = await open({ defaultValue: 'Intro.\n' });
  await act(async () => { editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'image', attrs: { src: 'a.png' } }] }); });
  await wait(600);
  const [field] = fields();
  field.focus();
  await type(field, 'Logo');
  expect(source()).toBe('Intro.\n\n![Logo](a.png)\n');
  await press(field, { key: 'z', metaKey: true });
  expect([source(), document.activeElement === field]).toEqual(['Intro.\n\n![](a.png)\n', true]);
  await press(field, { key: 'z', metaKey: true });
  expect([source(), fields().length, document.activeElement === editor.view.dom]).toEqual(['Intro.\n', 0, true]);
});
it('leaves the keyboard in the page when an uploaded image arrives', async () => {
  let arrive: (path: string) => void = () => {};
  const editor = await open({ defaultValue: 'One.\n', uploadImage: () => new Promise<string>(done => { arrive = done; }) });
  await act(async () => { editor.view.focus(); });
  const clipboardData = { files: [new File(['pixels'], 'a.png', { type: 'image/png' })], getData: () => '' };
  await act(async () => { editor.view.dom.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData })); });
  await act(async () => editor.view.dispatch(editor.state.tr.insertText('Typing goes on.')));
  await act(async () => arrive('media/1'));
  await wait();
  expect(source()).toBe('One.\n\n![](media/1)\n\nTyping goes on.\n');
  // The caret is still at the end of what was typed.
  const { $from } = editor.state.selection;
  expect([fields().length, document.activeElement === editor.view.dom, $from.parent.textContent, $from.parentOffset]).toEqual([1, true, 'Typing goes on.', 15]);
  // The image that just arrived says that it needs a description, and takes one.
  expect([hintOf(fields()[0]), warningOf(fields()[0])]).toEqual(['Describe this image for people who cannot see it.', true]);
  await type(fields()[0], 'Foto del aula');
  expect(source()).toBe('One.\n\n![Foto del aula](media/1)\n\nTyping goes on.\n');
});
it('keeps the field while its image is the selected block', async () => {
  const editor = await open({ defaultValue: 'Intro.\n\n![](a.png)\n' }), [field] = fields();
  await act(async () => { editor.commands.setNodeSelection(9); });
  expect(editor.state.selection.toJSON()).toMatchObject({ type: 'node', anchor: 9 });
  field.focus();
  await type(field, 'L');
  await type(field, 'Logo');
  expect([source(), fields()[0] === field, document.activeElement === field, field.value]).toEqual(['Intro.\n\n![Logo](a.png)\n', true, true, 'Logo']);
  // Typing in the page would have replaced a selected image. Typing in its field does not.
  expect(images(editor.getJSON())).toHaveLength(1);
});
it('does not drag the image along with a press that starts in its field', async () => {
  await open({ defaultValue: '![Logo](a.png)\n' });
  const [field] = fields(), block = field.closest<HTMLElement>('.node-image')!;
  // The image itself can be dragged to another place.
  expect(block.draggable).toBe(true);
  await act(async () => { field.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
  expect(block.draggable).toBe(false);
  await act(async () => { window.dispatchEvent(new MouseEvent('pointerup')); });
  expect(block.draggable).toBe(true);
  // A press on the image is not held back.
  await act(async () => { block.querySelector('img')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
  expect(block.draggable).toBe(true);
});
it('shows a description as plain text when the page cannot be edited', async () => {
  const editor = await open({ defaultValue: '![Logo](a.png)\n\n![](b.png)\n' });
  await act(async () => { editor.setEditable(false); });
  await wait();
  expect(fields()).toEqual([]);
  expect([...host.querySelectorAll('.ink-image-block')].map(figure => figure.querySelector('figcaption')?.textContent)).toEqual(['Logo', undefined]);
  expect(host.querySelector('.ink-description-hint, .ink-description svg')).toBeNull();
  await act(async () => { editor.setEditable(true); });
  await wait();
  expect(fields().map(field => field.value)).toEqual(['Logo', '']);
});
it('takes the spaces around a description away when the field loses the keyboard', async () => {
  await open({ defaultValue: '![](a.png)\n' });
  const [field] = fields();
  field.focus();
  await type(field, '  A red button ');
  expect(source()).toBe('![  A red button ](a.png)\n');
  // Not while the window is left for another one: whoever comes back goes on typing after the space.
  const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  await act(async () => { field.blur(); });
  expect([field.value, source()]).toEqual(['  A red button ', '![  A red button ](a.png)\n']);
  away.mockRestore();
  field.focus();
  await act(async () => { field.blur(); });
  expect([field.value, source()]).toEqual(['A red button', '![A red button](a.png)\n']);
  // A description that is only visited stays as the page has it, whatever it looks like.
  await open({ defaultValue: '![ Two\nlines ](a.png)\n' });
  fields()[0].focus();
  await act(async () => { fields()[0].blur(); });
  expect([fields()[0].value, texts]).toEqual([' Two\nlines ', []]);
});
it('writes an image as it was when its description is taken away again', async () => {
  const original = '#  Odd  #\n\n![](a.png   "Title")\n\n<Unknown   x />\n', editor = await open({ defaultValue: original }), [field] = fields();
  await type(field, 'x');
  expect(source()).toBe('#  Odd  #\n\n![x](a.png "Title")\n\n<Unknown   x />\n');
  await type(field, '');
  expect(source()).toBe(original);
  expect(images(editor.getJSON())[0].attrs).toMatchObject({ src: 'a.png', alt: null, title: 'Title' });
});
it('saves with the keyboard from the field', async () => {
  const onSave = vi.fn();
  await open({ defaultValue: '![](a.png)\n', onSave, saveDelay: 60_000 });
  await type(fields()[0], 'Logo');
  await press(fields()[0], { key: 's', metaKey: true });
  expect(onSave).toHaveBeenCalledWith('![Logo](a.png)\n');
});
it('brings a description with Markdown characters back as it was typed', async () => {
  const descriptions = ['a ] b', 'a [ b', '[a]', 'a\\b', 'a \\ b', 'a\\]b', 'a\\\\b', '\\', '*a*', '**a** b', '_a_', 'snake_case_name', 'a*b*c', '`a`', 'a ` b', '``a`', '![x](y)', '[x](y)', '[x][x]', '[x]', 'a](b', '<b>', '{x}', 'a | b', '# a', 'AT&amp;T', 'a "b" c', '~~a~~', 'https://example.com', 'The [red] "Save" button: ] [link](x) {value} <Callout> *now* `x` \\ ñ'];
  // Also in a page that writes emphasis with _, and that has a definition, which gives [x] a meaning.
  for (const page of ['![](a.png)\n', 'Some _emphasis_ and [a link][x].\n\n- ![](a.png)\n\n[x]: https://example.com\n']) {
    await open({ defaultValue: page });
    for (const description of descriptions) {
      await type(fields()[0], description);
      expect(images(parse(source()!).doc).map(image => image.attrs!.alt), description + ' in ' + source()).toEqual([description]);
    }
    // And the field shows it again when the page is opened from that text.
    await open({ defaultValue: source() });
    expect(fields()[0].value).toBe(descriptions.at(-1));
  }
});
