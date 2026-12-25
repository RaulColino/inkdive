import { expect,it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { editorExtensions } from '../engine';
import { parse,serialize } from './mdx';
import { moveBlockTransaction } from './blocks';

it('reorders blocks while preserving their original MDX and unrelated source',()=>{
  const source='---\ntitle: Test\n---\n\n# Title\n\nFirst paragraph.\n\nSecond paragraph.\n\n<Custom value={42} />\n';
  const p=parse(source),schema=getSchema(editorExtensions());
  const state=EditorState.create({schema,doc:schema.nodeFromJSON(p.doc)});
  let position=-1;state.doc.forEach((n,offset)=>{if(n.textContent==='Second paragraph.')position=offset;});
  const tr=moveBlockTransaction(state,position,-1)!;
  expect(serialize(tr.doc.toJSON(),p.snapshot)).toBe(source.replace('First paragraph.\n\nSecond paragraph.','Second paragraph.\n\nFirst paragraph.'));
});
it('keeps frontmatter in the document preamble',()=>{
  const p=parse('---\ntitle: Test\n---\n\n# Title\n');
  const schema=getSchema(editorExtensions());
  const state=EditorState.create({schema,doc:schema.nodeFromJSON(p.doc)});
  expect(moveBlockTransaction(state,state.doc.firstChild!.nodeSize,-1)).toBeNull();
});
