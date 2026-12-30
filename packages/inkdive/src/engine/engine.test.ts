import { readFileSync } from 'node:fs';
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { createEngine, parse, schema, serialize } from './index';

const load = (source: string) => { const parsed = parse(source); return { ...parsed, doc: schema.nodeFromJSON(parsed.doc).toJSON() as JSONContent }; };
const types = (source: string) => load(source).doc.content!.map(node => node.type);
/** Change the first text that contains `from`, as typing would. */
function edit(source: string, from: string, to: string): string {
  const { doc, snapshot } = load(source);
  let done = false;
  const visit = (node: JSONContent) => {
    if (!done && node.text?.includes(from)) { node.text = node.text.replace(from, to); done = true; }
    node.content?.forEach(visit);
  };
  visit(doc);
  expect(done).toBe(true);
  return serialize(doc, snapshot);
}
/** Write every block again, as if all of them had been edited. */
const rewrite = (source: string) => serialize(load(source).doc);

it('is standalone, with no Fumadocs package installed', () => {
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  expect(Object.keys(packages).filter(name => name.includes('fumadocs'))).toEqual([]);
});

describe('untouched source', () => {
  it.each([
    ['odd spacing', '\n\n#  Title  #\n\n\n*  one\n*  two\n\n\n\nEnd'],
    ['no blank lines', '# A\nText\n- x\n- y\n'],
    ['Windows line endings', '# A\r\n\r\nText\r\n'],
    ['mixed line endings', '# A\r\n\nText\n'],
    ['byte order mark', '\uFEFF# A\n\nText\n'],
    ['only frontmatter', '---\ntitle: x\n---\n'],
    ['empty file', ''],
    ['only blank lines', '\n\n'],
  ])('keeps %s', (_, source) => {
    const { doc, snapshot } = load(source);
    expect(serialize(doc, snapshot)).toBe(source);
  });
});

describe('editing one block', () => {
  it('leaves every other byte alone', () => {
    const source = '---\ntitle: x\n---\nimport A from "./a";\n\n#  Title  #\n\nEdit me.\n\n\n*  odd\n*  list\n\n<Custom   value={ 42 } />\n\nThe *end*  ';
    expect(edit(source, 'Edit me.', 'Edited.')).toBe(source.replace('Edit me.', 'Edited.'));
  });
  it('works in files with Windows line endings or a byte order mark', () => {
    expect(edit('# A\r\n\r\nOne\r\n\r\n- x\r\n- y\r\n', 'x', 'z')).toBe('# A\r\n\r\nOne\r\n\r\n- z\r\n- y\r\n');
    expect(edit('\uFEFF# A\n\nOne\n\nTwo\n', 'One', '1')).toBe('\uFEFF# A\n\n1\n\nTwo\n');
  });
  it('keeps the line breaks of a wrapped paragraph', () => {
    expect(edit('One two three\nfour five six\nseven eight nine.\n', 'five', 'FIVE')).toBe('One two three\nfour FIVE six\nseven eight nine.\n');
  });
  it('follows the style of the file', () => {
    const source = '* one _a_ __b__\n* two\n\n1) x\n1) y\n\n~~~js\ncode\n~~~\n';
    expect(edit(edit(edit(source, 'two', '2'), 'y', 'z'), 'code', 'edited')).toBe('* one _a_ __b__\n* 2\n\n1) x\n1) z\n\n~~~js\nedited\n~~~\n');
  });
  it('adds no escapes that the text does not need', () => {
    const source = 'Set snake_case and a*b, then [toc] or C# at 5 > 3.\n\n## Install [#install]\n';
    expect(edit(edit(source, 'Set', 'Use'), 'Install', 'Setup')).toBe('Use snake_case and a*b, then [toc] or C# at 5 > 3.\n\n## Setup [#install]\n');
  });
  it('escapes text that would otherwise become markup', () => {
    for (const text of ['<Card>', '{value}', '*x*', '# x', '1. x', '- x', '`x`', '[x](y)', '&amp;']) {
      const written = edit('Some words.\n', 'Some words.', text), again = load(written).doc.content!;
      expect(again).toHaveLength(1);
      expect(again[0].content).toEqual([{ type: 'text', text }]);
    }
  });
  it('does not write a trailing space while someone is typing', () => {
    expect(edit('Hello\n\nNext\n', 'Hello', 'Hello ')).toBe('Hello\n\nNext\n');
  });
  it('keeps link titles, bare links, bold code, and code block titles', () => {
    const source = 'Go to https://a.co/x now, [b](./b.mdx "B"), **`c`**, and [`d`](./d.mdx).\n\n```ts title="a.ts" {1}\nlet a;\n```\n\n| A | B |\n| :- | -: |\n| 1 | **2** |\n';
    expect(rewrite(source)).toBe(source);
  });
});

describe('components', () => {
  it('writes compact and block layouts back the same way', () => {
    const source = '<Cards>\n  <Card title="A" href="./a">One.</Card>\n  <Card title="B" icon={<Icon />} description="Two." />\n</Cards>\n\n<Callout type="info">\n  Text.\n\n  - list\n</Callout>\n';
    expect(rewrite(source)).toBe(source);
  });
  it('changes only the attribute that was edited', () => {
    expect(edit('<Callout icon={x} title="Old" type="warn">\n  Text.\n</Callout>\n', 'Old', 'New "one"')).toBe('<Callout icon={x} title=\'New "one"\' type="warn">\n  Text.\n</Callout>\n');
  });
  it('renames a tab in its list of labels and in its value', () => {
    expect(edit('<Tabs items={["npm", "pnpm"]}>\n  <Tab value="npm">x</Tab>\n  <Tab value="pnpm">y</Tab>\n</Tabs>\n', 'npm', 'yarn')).toBe('<Tabs items={["yarn", "pnpm"]}>\n  <Tab value="yarn">x</Tab>\n  <Tab value="pnpm">y</Tab>\n</Tabs>\n');
  });
  it('keeps anything it cannot show as source, instead of losing part of it', () => {
    expect(types('<Tabs items={names}>\n  <Tab>x</Tab>\n</Tabs>\n')).toEqual(['mdxJsxFlowElement']);
    expect(types('<Cards>\n  <Card title="a" />\n  <Other />\n</Cards>\n')).toEqual(['mdxJsxFlowElement']);
    expect(types('<Card title={<b>x</b>} />\n\n<Accordion>\n  text\n</Accordion>\n')).toEqual(['mdxJsxFlowElement', 'mdxJsxFlowElement']);
    expect(types('[^1]: note\n\n- [x] a\n- b\n\n> [!NOTE]\n> text\n')).toEqual(['verbatim', 'verbatim', 'verbatim']);
  });
});

describe('custom components', () => {
  const engine = createEngine([
    { name: 'Steps', child: 'Step' }, { name: 'Step', body: true },
    { name: 'Accordion', title: 'title', body: true, template: '<Accordion title="Question">\n  Answer.\n</Accordion>' },
  ]);
  const source = '<Steps>\n  <Step value="kept">\n    ### One\n\n    Text.\n  </Step>\n\n  <Step>Two.</Step>\n</Steps>\n\n<Accordion title="Why?" id="why">\n  Because.\n</Accordion>\n';
  it('are source without a description, and editable with one', () => {
    expect(types(source)).toEqual(['mdxJsxFlowElement', 'mdxJsxFlowElement']);
    expect(engine.parse(source).doc.content!.map(node => node.type)).toEqual(['Steps', 'Accordion']);
  });
  it('keep their attributes and layout when edited', () => {
    const { doc, snapshot } = engine.parse(source), text = JSON.stringify(doc).replace('Because.', 'Why not.').replace('"Two."', '"2."');
    expect(engine.serialize(JSON.parse(text), snapshot)).toBe(source.replace('Because.', 'Why not.').replace('Two.', '2.'));
  });
  it('still includes the built-in ones', () => {
    expect(engine.parse('<Callout>Hi.</Callout>\n').doc.content![0].type).toBe('Callout');
  });
  it('explains mistakes in a description', () => {
    expect(() => createEngine([{ name: 'steps', body: true }])).toThrow('capital letter');
    expect(() => createEngine([{ name: 'Steps', child: 'Step' }])).toThrow('Step, which has no description');
    expect(() => createEngine([{ name: 'Empty' }])).toThrow('needs "body" or "child"');
  });
});

describe('structure', () => {
  it('does not merge two lists when the text between them is removed', () => {
    const { doc, snapshot } = load('- a\n\nText\n\n- b\n');
    doc.content!.splice(1, 1);
    expect(types(serialize(doc, snapshot))).toEqual(['bulletList', 'bulletList']);
  });
  it('does not turn a divider at the top into frontmatter', () => {
    const rule = { type: 'horizontalRule' };
    expect(types(serialize({ type: 'doc', content: [rule, rule] }))).toEqual(['horizontalRule', 'horizontalRule']);
  });
  it('reads bare email addresses', () => {
    expect(types('Write to "a_me@example.com", or (me@example.com).\n')).toEqual(['paragraph']);
  });
});
