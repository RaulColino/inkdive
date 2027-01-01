import { NodeSelection } from '@tiptap/pm/state';
import type { EditorState, Selection, Transaction } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeRangeSelection } from '@tiptap/extension-node-range';
import { dropPoint } from '@tiptap/pm/transform';

export interface BlockRange { from: number; to: number }
const fixedNodes = new Set(['frontmatter', 'mdxjsEsm', 'mdxInlineRegion', 'mdxBlockRegion']);
const listItems = new Set(['listItem', 'taskItem']);
const listWrappers = new Set(['bulletList', 'orderedList', 'taskList']);
/** Parts that stay where they are, including components that only exist inside another, such as Card and Tab. */
export const isFixed = (node: ProseMirrorNode) => fixedNodes.has(node.type.name) || 'tight' in node.attrs && !node.type.spec.group;

export function blockRangeAtNode(doc: ProseMirrorNode, position: number): BlockRange | null {
  if (position < 0 || position >= doc.content.size) return null;
  const node = doc.nodeAt(position);
  return node?.isBlock && !isFixed(node) ? { from: position, to: position + node.nodeSize } : null;
}

/** Target the block under a pointer position, skipping fixed regions and table internals. */
export function hoveredBlockAt(doc: ProseMirrorNode, position: number, inside = -1): BlockRange | null {
  if (inside >= 0 && inside < doc.content.size) {
    const direct = doc.nodeAt(inside);
    if (direct?.isBlock && direct.isAtom) return blockRangeAtNode(doc, inside);
  }
  if (!doc.content.size) return null;
  const at = doc.resolve(Math.max(0, Math.min(position, doc.content.size)));
  if (!at.depth) {
    if (at.nodeAfter?.isBlock) return blockRangeAtNode(doc, at.pos);
    if (at.nodeBefore?.isBlock) return blockRangeAtNode(doc, at.pos - at.nodeBefore.nodeSize);
    return null;
  }
  let maxDepth = at.depth;
  for (let depth = 1; depth <= at.depth; depth++) {
    if (at.node(depth).type.name === 'table') {
      maxDepth = depth;
      break;
    }
  }
  for (let depth = maxDepth; depth >= 1; depth--) {
    const node = at.node(depth);
    if (!node.isBlock || isFixed(node)) continue;
    if (['tableRow', 'tableCell', 'tableHeader'].includes(node.type.name)) continue;
    const parent = at.node(depth - 1);
    if (listItems.has(parent.type.name) && at.index(depth - 1) === 0) continue;
    if (listWrappers.has(node.type.name) && maxDepth > depth) continue;
    return blockRangeAtNode(doc, at.before(depth));
  }
  return null;
}

function blockAtPosition(doc: ProseMirrorNode, position: number): BlockRange | null {
  if (!doc.content.size) return null;
  const at = doc.resolve(Math.max(0, Math.min(position, doc.content.size - 1)));
  if (!at.depth) return blockRangeAtNode(doc, at.pos);
  for (let depth = at.depth; depth > 0; depth--) {
    if (['listItem', 'taskItem'].includes(at.node(depth).type.name)) return blockRangeAtNode(doc, at.before(depth));
  }
  return blockRangeAtNode(doc, at.before(1));
}

export function focusedBlockRange(state: EditorState): BlockRange | null {
  const selection = state.selection;
  if (selection instanceof NodeSelection) {
    return blockRangeAtNode(state.doc, selection.from) || blockAtPosition(state.doc, selection.from + 1);
  }
  return blockAtPosition(state.doc, selection.empty ? selection.head : Math.max(selection.from, selection.head - 1));
}

function validRange(state: Pick<EditorState, 'doc'>, range: BlockRange): boolean {
  if (range.from < 0 || range.to <= range.from || range.to > state.doc.content.size) return false;
  const from = state.doc.resolve(range.from), to = state.doc.resolve(range.to);
  if (!from.sameParent(to)) return false;
  let position = range.from;
  while (position < range.to) {
    const node = state.doc.nodeAt(position);
    if (!node?.isBlock || isFixed(node)) return false;
    position += node.nodeSize;
  }
  return position === range.to;
}

export function selectedBlockRange(state: EditorState): BlockRange | null {
  if (state.selection.empty || state.selection instanceof NodeSelection) return focusedBlockRange(state);
  const first = blockAtPosition(state.doc, state.selection.from);
  const last = blockAtPosition(state.doc, Math.max(state.selection.from, state.selection.to - 1));
  if (!first || !last) return null;
  let range = { from: first.from, to: last.to };
  if (!state.doc.resolve(first.from).sameParent(state.doc.resolve(last.from))) {
    const from = state.selection.$from, to = state.doc.resolve(Math.max(state.selection.from, state.selection.to - 1));
    if (!from.depth || !to.depth) return null;
    const firstRoot = blockRangeAtNode(state.doc, from.before(1)), lastRoot = blockRangeAtNode(state.doc, to.before(1));
    if (!firstRoot || !lastRoot) return null;
    range = { from: firstRoot.from, to: lastRoot.to };
  }
  return validRange(state, range) ? range : null;
}

export function selectionForBlockRange(state: Pick<EditorState, 'doc'>, range: BlockRange): Selection | null {
  if (!validRange(state, range)) return null;
  const node = state.doc.nodeAt(range.from)!;
  return node.nodeSize === range.to - range.from
    ? NodeSelection.create(state.doc, range.from)
    : NodeRangeSelection.create(state.doc, range.from, range.to, state.doc.resolve(range.from).depth);
}

export function moveBlockRangeTransaction(state: EditorState, range: BlockRange, direction: -1 | 1): Transaction | null {
  if (!validRange(state, range)) return null;
  const from = state.doc.resolve(range.from), to = state.doc.resolve(range.to);
  const index = direction < 0 ? from.index() - 1 : to.index();
  if (index < 0 || index >= from.parent.childCount) return null;
  const sibling = from.parent.child(index);
  if (isFixed(sibling)) return null;
  const destination = direction < 0 ? range.from - sibling.nodeSize : range.to + sibling.nodeSize;
  const content = state.doc.slice(range.from, range.to).content;
  const tr = state.tr.delete(range.from, range.to);
  const insertion = tr.mapping.map(destination);
  tr.insert(insertion, content);
  const next = selectionForBlockRange({ doc: tr.doc }, { from: insertion, to: insertion + content.size });
  if (next) tr.setSelection(next);
  return tr.scrollIntoView();
}

export function dropBlockRangeTransaction(state: EditorState, range: BlockRange, destination: number): Transaction | null {
  const selection = selectionForBlockRange(state, range);
  if (!selection || destination < 0 || destination > state.doc.content.size) return null;
  let preambleEnd = 0;
  for (let index = 0; index < state.doc.childCount; index++) {
    const node = state.doc.child(index);
    if (!['frontmatter', 'mdxjsEsm'].includes(node.type.name)) break;
    preambleEnd += node.nodeSize;
  }
  const slice = selection.content();
  const insertion = dropPoint(state.doc, Math.max(destination, preambleEnd), slice);
  if (insertion === null || (insertion >= range.from && insertion <= range.to)) return null;
  const tr = state.tr;
  selection.replace(tr);
  const position = tr.mapping.map(insertion);
  if (!slice.openStart && !slice.openEnd && slice.content.childCount === 1) {
    tr.replaceRangeWith(position, position, slice.content.firstChild!);
  } else {
    tr.replaceRange(position, position, slice);
  }
  let end = position;
  tr.mapping.maps.at(-1)?.forEach((_oldFrom, _oldTo, _newFrom, newTo) => { end = Math.max(end, newTo); });
  const next = selectionForBlockRange({ doc: tr.doc }, { from: position, to: end });
  if (next) tr.setSelection(next);
  return tr.scrollIntoView();
}

