import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { editorExtensions } from '../engine';
import { parse, serialize } from './mdx';

const sample = '---\ntitle: "Preserve me"\ncustom: [one, two]\n---\n\nimport Demo from "./Demo";\n\n# Getting started\n\nEdit this paragraph.\n\n<Callout type="info" title="Notice">\n  This is important.\n</Callout>\n\n<Demo value={42} />\n\n{someExpression}\n\n```ts title="example.ts"\nconst hello = "world";\n```\n\nA footnote[^1].\n\n[^1]: Keep this exactly.\n';

describe('MDX preservation through the actual editor schema', () => {
  const schema = getSchema(editorExtensions());
  it('round-trips untouched source byte for byte', () => {
    const parsed = parse(sample);
    const liveDoc = schema.nodeFromJSON(parsed.doc);
    expect(serialize(liveDoc.toJSON(), parsed.snapshot)).toBe(sample);
  });
  it('preserves unrelated blocks when editing prose', () => {
    const parsed = parse(sample);
    const doc = structuredClone(parsed.doc);
    const block = doc.content?.find(n => n.type === 'paragraph' && n.content?.[0]?.text === 'Edit this paragraph.');
    block!.content![0].text = 'Changed this paragraph.';
    const result = serialize(schema.nodeFromJSON(doc).toJSON(), parsed.snapshot);
    expect(result).toBe(sample.replace('Edit this paragraph.', 'Changed this paragraph.'));
  });
  it('round-trips nested cards and tabs', () => {
    const source = '<Cards>\n  <Card title="Guide" href="./guide">Read this.</Card>\n</Cards>\n\n<Tabs items={["npm", "pnpm"]}>\n  <Tab>npm install</Tab>\n  <Tab>pnpm add</Tab>\n</Tabs>\n';
    const p = parse(source);
    expect(serialize(schema.nodeFromJSON(p.doc).toJSON(), p.snapshot)).toBe(source);
  });
  it('reports malformed MDX rather than replacing it', () => {
    expect(() => parse('<Callout>unterminated')).toThrow();
  });
});
