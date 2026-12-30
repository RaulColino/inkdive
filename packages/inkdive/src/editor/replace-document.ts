import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';

/** The nearest place to type. Source blocks such as frontmatter are skipped, so no key press can replace them. */
export function caretNear(doc: ProseMirrorNode, position: number): Selection {
  const at = doc.resolve(Math.min(position, doc.content.size));
  return Selection.findFrom(at, 1, true) || Selection.findFrom(at, -1, true) || Selection.near(at);
}

/**
 * Load text that did not come from typing in this editor: a disk change, or an edit made in source view.
 *
 * Undo must not cross this point. Otherwise it would bring back the previous document, and autosave
 * would write that over the newer file. prosemirror-history accepts a complete history state as
 * transaction metadata (undo itself works that way), so one transaction replaces the text and starts
 * a fresh history. The caret stays near its old position.
 */
export function replaceDocument(editor: Editor, content: JSONContent): void {
  const caret = editor.state.selection.from;
  editor.chain().setContent(content, { emitUpdate: false }).command(({ tr, state }) => {
    const history = state.plugins.find(plugin => (plugin as unknown as { key: string }).key.startsWith('history$'));
    const field = history?.spec.state;
    if (history && field) tr.setMeta(history, { redo: false, historyState: (field.init as () => unknown)() });
    tr.setSelection(caretNear(tr.doc, caret));
    return true;
  }).run();
}
