import { expect, it } from 'vitest';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { parse, schema, serialize } from '../engine';
import { blockRangeAtNode, dropBlockRangeTransaction, focusedBlockRange, hoveredBlockAt, moveBlockRangeTransaction, selectedBlockRange, selectionForBlockRange } from './block-ranges';

function fixture(source: string) {
  const parsed = parse(source);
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
it('resolves hovered blocks cleanly across paragraphs, atoms, lists, tables, and components', () => {
  const page = fixture(
    '---\ntitle: Test\n---\n\nParagraph.\n\n```drawio\n<mxfile/>\n```\n\n- First\n- Second\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n<Callout title="Note">\n  Body.\n</Callout>\n\n<Cards>\n  <Card title="One">Text</Card>\n</Cards>\n'
  );
  const { doc } = page.state;
  const findPos = (type: string, text?: string) => {
    let found = -1;
    doc.descendants((node, pos) => {
      if (found < 0 && node.type.name === type && (text === undefined || node.textContent === text)) found = pos;
    });
    return found;
  };
  const para = findPos('paragraph', 'Paragraph.');
  expect(hoveredBlockAt(doc, para + 2)).toEqual(blockRangeAtNode(doc, para));
  expect(hoveredBlockAt(doc, 0, 0)).toBeNull();
  const diagram = findPos('drawio');
  expect(hoveredBlockAt(doc, diagram, diagram)).toEqual(blockRangeAtNode(doc, diagram));
  const secondItem = findPos('listItem', 'Second');
  const secondPara = findPos('paragraph', 'Second');
  expect(hoveredBlockAt(doc, secondPara + 2)).toEqual(blockRangeAtNode(doc, secondItem));
  const table = findPos('table');
  const cellPara = findPos('paragraph', '1');
  expect(hoveredBlockAt(doc, cellPara + 1)).toEqual(blockRangeAtNode(doc, table));
  const callout = findPos('Callout');
  let calloutTitle = -1;
  doc.nodeAt(callout)!.descendants((node, rel) => {
    if (calloutTitle < 0 && node.type.name === 'mdxInlineRegion') calloutTitle = callout + 1 + rel;
  });
  expect(hoveredBlockAt(doc, calloutTitle + 1)).toEqual(blockRangeAtNode(doc, callout));
  const cards = findPos('Cards');
  const card = findPos('Card');
  let cardTitle = -1;
  doc.nodeAt(card)!.descendants((node, rel) => {
    if (cardTitle < 0 && node.type.name === 'mdxInlineRegion') cardTitle = card + 1 + rel;
  });
  expect(hoveredBlockAt(doc, cardTitle + 1)).toEqual(blockRangeAtNode(doc, cards));
});
