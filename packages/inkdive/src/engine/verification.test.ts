import type { JSONContent } from '@tiptap/core';
import { expect, it } from 'vitest';
import { parse, schema, serialize } from './index';

// Cross block boundaries as well as individual syntax: removing or moving a block
// can make previously separate Markdown constructs join into a different document.
const blocks = [
  '# Heading', 'Plain **bold** and _italic_.', '- first\n- second', '* first\n* second',
  '3) first\n4) second', '- [ ] task\n- [x] done', '> Quoted\n> text.', '---',
  '```ts title="example"\nconst x = `<tag>{value}`;\n```',
  '| A | B |\n| :- | -: |\n| one | two |',
  '<Callout type="warn">\n  Body.\n</Callout>', '<Custom   value={ 42 } />',
  'Text {expression} and <Inline x={1} />.',
  '<Cards>\n  <Card title="A" href="./a">Body.</Card>\n</Cards>',
  '<Tabs items={["one","two"]}>\n  <Tab value="one">First.</Tab>\n  <Tab value="two">Second.</Tab>\n</Tabs>',
  '[^1]: Preserved note.', '![Picture](./a.svg "Title")', '[link](./target.mdx "Target")',
];
const pages = blocks.flatMap(before => blocks.map(after =>
  '---\ntitle: QA\n---\n\nimport X from "./X";\n\n' + before + '\n\nEditable needle.\n\n' + after + '\n',
));
const normalized = (doc: JSONContent) => schema.nodeFromJSON(doc).toJSON();
const edit = (node: JSONContent) => {
  if (node.text === 'Editable needle.') node.text = 'Edited marker.';
  node.content?.forEach(edit);
};

it('preserves every byte around an edit across pairs of supported and preserved blocks', () => {
  for (const source of pages) {
    const { doc, snapshot } = parse(source), content = normalized(doc);
    expect(serialize(content, snapshot), source).toBe(source);
    edit(content);
    expect(serialize(content, snapshot), source).toBe(source.replace('Editable needle.', 'Edited marker.'));
  }
});

it('keeps document meaning when a block moves or is deleted across every pair', () => {
  for (const source of pages) {
    for (const action of ['move', 'delete']) {
      const { doc, snapshot } = parse(source), content = normalized(doc);
      if (action === 'move') {
        const [last] = content.content!.splice(-1, 1);
        content.content!.splice(2, 0, last);
      } else content.content!.splice(2, 1);
      const written = serialize(content, snapshot);
      expect(normalized(parse(written).doc), action + '\n' + source).toEqual(content);
    }
  }
});

it('preserves BOM and line endings around single-block edits', () => {
  for (const newline of ['\n', '\r\n']) for (const mark of ['', '\uFEFF']) {
    const source = mark + ['# Windows', '', 'Editable needle.', '', '*  untouched', '*  list', ''].join(newline);
    const { doc, snapshot } = parse(source), content = normalized(doc);
    expect(serialize(content, snapshot)).toBe(source);
    edit(content);
    expect(serialize(content, snapshot)).toBe(source.replace('Editable needle.', 'Edited marker.'));
  }
});
