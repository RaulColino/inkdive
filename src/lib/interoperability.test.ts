import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile } from '@mdx-js/mdx';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import { getSchema } from '@tiptap/core';
import { editorExtensions } from '../engine';
import { parse, serialize } from './mdx';

const root=resolve('samples');
const files=readdirSync(root,{recursive:true}).map(String).filter(p=>/\.mdx?$/.test(p));
describe('saved samples compile as MDX',()=>{
  for(const name of files)it(name,async()=>{
    const source=readFileSync(resolve(root,name),'utf8'),parsed=parse(source);
    const schema=getSchema(editorExtensions());
    const saved=serialize(schema.nodeFromJSON(parsed.doc).toJSON(),parsed.snapshot);
    expect(saved).toBe(source);
    const result=await compile({path:resolve(root,name),value:saved},{remarkPlugins:[remarkFrontmatter,remarkGfm]});
    expect(String(result)).toContain('export default');
  });
});
