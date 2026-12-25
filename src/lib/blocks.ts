import { NodeSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';

/** Reorder siblings without pulling a list item or component region out of its schema. */
export function moveBlockTransaction(state:EditorState, position:number, direction:-1|1):Transaction|null {
  if(position<0||position>state.doc.content.size)return null;
  const node=state.doc.nodeAt(position);
  if(!node || ['frontmatter','mdxjsEsm','mdxInlineRegion','mdxBlockRegion'].includes(node.type.name))return null;
  const at=state.doc.resolve(position),index=at.index(),other=index+direction;
  if(other<0||other>=at.parent.childCount)return null;
  const sibling=at.parent.child(other);
  if(['frontmatter','mdxjsEsm'].includes(sibling.type.name))return null;
  const destination=direction<0?position-sibling.nodeSize:position+node.nodeSize+sibling.nodeSize;
  const tr=state.tr.delete(position,position+node.nodeSize);
  const insertion=tr.mapping.map(destination);
  tr.insert(insertion,node);
  tr.setSelection(NodeSelection.create(tr.doc,insertion));
  return tr.scrollIntoView();
}
