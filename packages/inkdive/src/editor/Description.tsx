import { useEffect, useId, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { TriangleAlert } from 'lucide-react';
import { lineAt } from './uploads';

/** A description is one line of text, so a line break that is typed or pasted becomes a space. */
export const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ');

/**
 * Whether this key press belongs to a word that is being composed, as in Japanese, where Enter accepts the word.
 * Some browsers end the word before they report the key, and then only the key code 229 tells.
 */
export const isComposing = (event: KeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229;

/**
 * Gives the keyboard back to the page, with the caret below the image or the diagram at `pos`. That is an empty line below
 * its block: the one that is there, or else a new one. Text that follows an image in its own paragraph stands below it
 * already, so the caret goes in front of that text.
 */
export function continueBelow(view: EditorView, pos: number): void {
  // First, because the field that loses the keyboard may still write to the page.
  view.focus();
  const { doc, schema: { nodes: { paragraph } }, tr } = view.state, node = doc.nodeAt(pos);
  if (!node) return;
  const $end = doc.resolve(pos + node.nodeSize);
  let caret = $end.pos;
  if (!node.isInline || $end.parentOffset === $end.parent.content.size) {
    const at = lineAt($end), below = doc.resolve(at).nodeAfter;
    if (below?.type !== paragraph || below.content.size) tr.insert(at, paragraph.create());
    caret = at + 1;
  }
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
}

/**
 * An image can be dragged to another place, and the field stands inside it. A press that starts in the field would drag the
 * image along, instead of putting the caret there or selecting text. So the image cannot be dragged until the press ends.
 */
function holdStill(event: PointerEvent<HTMLElement>): void {
  const block = event.currentTarget.closest<HTMLElement>('[draggable="true"]');
  if (!block) return;
  const release = () => {
    block.draggable = true;
    for (const name of ['pointerup', 'pointercancel'] as const) window.removeEventListener(name, release, true);
  };
  block.draggable = false;
  for (const name of ['pointerup', 'pointercancel'] as const) window.addEventListener(name, release, true);
}

export interface DescriptionProps {
  editor: Editor;
  /** Where the image or the diagram stands in the page. */
  getPos: () => number | undefined;
  /** The description that the page has. */
  value: string;
  /** Called with the description after every change, also while the keyboard is still in the field. */
  onChange: (text: string) => void;
  /** Name of the field, for screen readers. */
  name: string;
  /** Stands in the field while it is empty. */
  hint: string;
  /** The image needs a description, so an empty field has a warning sign. Without it, the hint is quieter. */
  needed?: boolean;
  /** Turns what is typed into what the page can hold. Default: one line. */
  clean?: (text: string) => string;
  /** The element for the description of a page that cannot be edited. */
  as?: 'figcaption' | 'div';
}

/**
 * The description of an image or a diagram, for people who cannot see it, in a field below it.
 * Enter goes on in the page below. Undo and redo are those of the page, so there is one history.
 */
export function Description({ editor, getPos, value, onChange, name, hint, needed = false, clean = oneLine, as: Caption = 'div' }: DescriptionProps) {
  // The page hands a change back a moment after it was typed. Until then the field keeps its own text, so the caret stays
  // where it is. `written` is the last text that went to the page.
  const [text, setText] = useState(value), written = useRef(value), composing = useRef(false), typedIn = useRef(false), hintId = useId();
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  // Undo, redo, and a page that is loaded again change the description from outside.
  useEffect(() => { if (value !== written.current) { written.current = value; setText(value); } }, [value]);
  // Whether the page can be edited is not part of its text, so nothing else says when that changes.
  useEffect(() => { editor.on('update', redraw); return () => { editor.off('update', redraw); }; }, [editor]);
  if (!editor.isEditable) return value ? <Caption className="ink-description">{value}</Caption> : null;

  /** `field` is given by the keyboard: it has what was typed, and the caret. */
  const write = (typed: string, field?: HTMLTextAreaElement) => {
    const next = clean(typed);
    // A word that is being composed stays as the keyboard wrote it. Changing it would end the word.
    setText(composing.current ? typed : next);
    typedIn.current ||= !!field;
    if (field && next !== typed && !composing.current) {
      // The caret goes to the end of a text that is changed under it, as when a line break becomes a space. This puts it back.
      const caret = clean(typed.slice(0, field.selectionStart)).length;
      queueMicrotask(() => { if (field.value === next) field.setSelectionRange(caret, caret); });
    }
    if (next !== written.current) { written.current = next; onChange(next); }
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const key = event.key.toLowerCase();
    if (key === 'enter') {
      if (isComposing(event)) return;
      event.preventDefault();
      const pos = getPos();
      if (typeof pos === 'number') continueBelow(editor.view, pos);
    } else if ((event.metaKey || event.ctrlKey) && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) editor.commands.redo(); else editor.commands.undo();
      // Undo can take the image away, and this field with it.
      if (!event.currentTarget.isConnected) editor.view.focus();
    }
  };
  // The spaces around what was typed go when the field loses the keyboard. Not when the whole window loses it: someone who
  // looks at another window comes back to go on typing, after the space. And a field that was only visited stays as it is.
  const tidy = () => {
    if (!typedIn.current || !document.hasFocus()) return;
    typedIn.current = false;
    write(text.trim());
  };
  const empty = !text.trim();
  return <div className={'ink-description' + (empty ? ' ink-empty' : '') + (empty && needed ? ' ink-undescribed' : '')} onPointerDown={holdStill} onDoubleClick={event => event.stopPropagation()}>
    {empty && needed && <TriangleAlert size={14} aria-hidden="true"/>}
    {/* The text is drawn a second time, out of sight, so the field is as high as its text. */}
    <span className="ink-description-field" data-text={text}>
      <textarea rows={1} name="description" value={text} aria-label={name} aria-describedby={empty ? hintId : undefined}
        onChange={event => write(event.target.value, event.target)}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={event => { composing.current = false; write(event.currentTarget.value, event.currentTarget); }}
        onKeyDown={keys}
        onBlur={tidy}/>
      {empty && <span id={hintId} className="ink-description-hint">{hint}</span>}
    </span>
  </div>;
}
