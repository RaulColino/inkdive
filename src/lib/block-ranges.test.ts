import { expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { editorExtensions } from '../engine';
import { parse, serialize } from './mdx';
import { blockRangeAtNode, dropBlockRangeTransaction, focusedBlockRange, moveBlockRangeTransaction, selectedBlockRange, selectionForBlockRange } from './block-ranges';

function fixture(source: string) {
  const parsed = parse(source), schema = getSchema(editorExtensions());
  const state = EditorState.create({ schema, doc: schema.nodeFromJSON(parsed.doc) });
  const positions: Record<string, number> = {};
  state.doc.descendants((node, pos) => { if (node.isTextblock) positions[node.textContent] = pos; });
  return { parsed, state, positions };
}
it('targets the focused block instead of a previously hovered block', () => {
  const { state, positions } = fixture('# Title\n\nFirst.\n\nSecond.\n');
  const focused = state.apply(state.tr.setSelection(TextSelection.create(state.doc, positions['Second.'] + 2)));
  expect(focusedBlockRange(focused)?.from).toBe(positions['Second.']);
});
it('keeps a selected atom targeted at its own position', () => {
  const { state } = fixture('![Image](./image.png)\n\nText.\n');
  const selected = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 0)));
  expect(focusedBlockRange(selected)).toEqual({ from: 0, to: state.doc.firstChild!.nodeSize });
});
it('moves every selected block together and preserves surrounding source', () => {
  const source = '---\ntitle: Test\n---\n\n# Title\n\nFirst.\n\nSecond.\n\nThird.\n\n<Custom value={42} />\n';
  const { state, positions, parsed } = fixture(source);
  const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, positions['First.'] + 2, positions['Second.'] + 4)));
  const range = selectedBlockRange(selected)!;
  expect(selectionForBlockRange(selected, range)?.content().content.childCount).toBe(2);
  const moved = moveBlockRangeTransaction(selected, range, 1)!;
  expect(serialize(moved.doc.toJSON(), parsed.snapshot)).toBe(source.replace('First.\n\nSecond.\n\nThird.', 'Third.\n\nFirst.\n\nSecond.'));
});
it('targets a list item without dragging its whole list', () => {
  const { state, positions } = fixture('- First item\n- Second item\n');
  const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, positions['Second item'] + 2)));
  const range = focusedBlockRange(selected)!;
  expect(state.doc.nodeAt(range.from)?.type.name).toBe('listItem');
});
it('does not expose metadata as draggable blocks', () => {
  const { state } = fixture('---\ntitle: Test\n---\n\n# Title\n');
  expect(blockRangeAtNode(state.doc, 0)).toBeNull();
  expect(selectionForBlockRange(state, { from: 0, to: state.doc.firstChild!.nodeSize })).toBeNull();
});
it('drops selected blocks together without copying or losing their source', () => {
  const source = '# Title\n\nFirst.\n\nSecond.\n\nThird.\n';
  const { state, positions, parsed } = fixture(source);
  const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, positions['First.'] + 2, positions['Second.'] + 3)));
  const tr = dropBlockRangeTransaction(selected, selectedBlockRange(selected)!, state.doc.content.size)!;
  expect(serialize(tr.doc.toJSON(), parsed.snapshot)).toBe('# Title\n\nThird.\n\nFirst.\n\nSecond.\n');
});
it('keeps metadata ahead of a block dropped at the top', () => {
  const source = '---\ntitle: Test\n---\n\n# Title\n\nFirst.\n';
  const { state, positions, parsed } = fixture(source);
  const range = blockRangeAtNode(state.doc, positions['First.'])!;
  const tr = dropBlockRangeTransaction(state, range, 0)!;
  expect(serialize(tr.doc.toJSON(), parsed.snapshot)).toBe('---\ntitle: Test\n---\n\nFirst.\n\n# Title\n');
});
it('treats a drop inside the original range as a no-op', () => {
  const { state, positions } = fixture('First.\n\nSecond.\n');
  const range = blockRangeAtNode(state.doc, positions['First.'])!;
  expect(dropBlockRangeTransaction(state, range, range.from + 2)).toBeNull();
});
