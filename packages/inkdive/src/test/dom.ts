import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Editor } from '@tiptap/core';

// jsdom has no layout, so stub the measurements ProseMirror asks for.
const box = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});
Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => box });
Object.assign(document, { elementFromPoint: () => null });
// It has no modal dialogs either.
HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
HTMLDialogElement.prototype.close ??= function () { this.open = false; };

export const wait = (ms = 40) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
export async function render(node: ReactNode) {
  const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
  await act(async () => root.render(node));
  await wait();
  return { host, unmount: async () => { await act(async () => root.unmount()); host.remove(); } };
}
export async function click(element: Element | null | undefined) {
  if (!element) throw new Error('Nothing to click.');
  await act(async () => (element as HTMLElement).click());
  await wait();
}
export const button = (host: Element, text: string) => [...host.querySelectorAll('button')].find(b => b.textContent!.trim().startsWith(text));
/** The field with the MDX source. Images and diagrams have fields of their own, for their descriptions. */
export const sourceOf = (host: Element) => host.querySelector<HTMLTextAreaElement>('.ink-source-editor textarea')!;
export const editorOf = (host: Element) => (host.querySelector('.document-pane:not([hidden]) .ink-prose, .ink-prose') as unknown as { editor: Editor }).editor;
export async function typeAt(editor: Editor, position: number, text: string) {
  await act(async () => { editor.commands.setTextSelection(position); });
  for (const character of text) {
    await act(async () => editor.view.dispatch(editor.state.tr.insertText(character)));
    await wait(5);
  }
}
