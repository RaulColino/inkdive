import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEngine, parse } from '../engine';
import { toBlocks } from './index';
import type { ConversionResult } from './index';

const directory = new URL('../../contract/blocks/v1/fixtures/', import.meta.url);
const read = (file: string) => readFileSync(fileURLToPath(new URL(file, directory)), 'utf8');
const manifest = JSON.parse(read('manifest.json')) as { producerCases: { name: string; source: string; blocks: string }[]; unsupportedSource: string };
const convert = (source: string) => toBlocks(parse(source).doc);
const errors = (result: ConversionResult) => {
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty('blocks');
  if (result.ok) throw new Error('Expected conversion problems.');
  return result.problems;
};
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('portable block conversion', () => {
  for (const fixture of manifest.producerCases) it(`matches the independent ${fixture.name} golden array exactly`, () => {
    expect(convert(read(fixture.source))).toEqual({ ok: true, blocks: JSON.parse(read(fixture.blocks)) });
  });

  it('refuses every unsupported source fixture without returning a partial body', () => {
    const cases = JSON.parse(read(manifest.unsupportedSource)) as { name: string; source: string; syntaxError?: boolean }[];
    for (const fixture of cases) {
      if (fixture.syntaxError) { expect(() => parse(fixture.source)).toThrow(); continue; }
      expect(errors(convert(fixture.source)).length, fixture.name).toBeGreaterThan(0);
    }
  });

  it('reports all supported-node failures at precise nested input paths', () => {
    const result = toBlocks(doc(
      { type: 'blockquote', content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'Before ' },
          { type: 'inlineSource', attrs: { value: '{1 + 1}' } },
          { type: 'image', attrs: { src: './inline.png', alt: 'Inline' } },
        ] },
        { type: 'heading', attrs: { level: 8 }, content: [{ type: 'text', text: 'Bad heading' }] },
      ] },
      { type: 'drawio', attrs: { meta: null, value: '<mxfile/>' } },
      { type: 'futureWidget' },
    ));
    expect(errors(result).map(({ code, path }) => ({ code, path }))).toEqual([
      { code: 'unsupported-node', path: '/content/0/content/0/content/1' },
      { code: 'inline-image', path: '/content/0/content/0/content/2' },
      { code: 'invalid-node', path: '/content/0/content/1/attrs/level' },
      { code: 'missing-diagram-picture', path: '/content/1/attrs/meta' },
      { code: 'unsupported-node', path: '/content/2' },
    ]);
  });

  it('reads static literal attributes without evaluating code', () => {
    const result = convert('<Callout type={"success"} title={"A note"}>\n  Done.\n</Callout>\n\n<Cards>\n  <Card title="Next" href={\'./next.mdx\'}>Continue.</Card>\n</Cards>');
    expect(result).toEqual({ ok: true, blocks: [
      { type: 'callout', kind: 'success', title: 'A note', blocks: [{ type: 'paragraph', text: [{ text: 'Done.' }] }] },
      { type: 'cards', cards: [{ title: 'Next', link: { url: './next.mdx' }, blocks: [{ type: 'paragraph', text: [{ text: 'Continue.' }] }] }] },
    ] });
    const rejected = convert('<Callout type={neverExecuteThis()}>\n  Text.\n</Callout>\n\n<Cards {...neverExecuteThis()}>\n  <Card title="Next" href={neverExecuteThis()}>Continue.</Card>\n</Cards>');
    expect(errors(rejected).filter(item => item.code === 'unsupported-attribute')).toHaveLength(3);
  });

  it('reports component properties and formatting that cannot be represented', () => {
    expect(errors(convert('<Callout icon="star">\n  Text.\n</Callout>'))[0].code).toBe('unsupported-attribute');
    expect(errors(toBlocks(doc({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'underline' }] }] })))[0]).toMatchObject({ code: 'unsupported-mark', path: '/content/0/content/0/marks/0' });
    expect(errors(convert('[![A linked image](./image.png)](./page.mdx)'))[0].code).toBe('unsupported-mark');
    expect(errors(convert('<Callout type="info" type="warn">Text.</Callout>'))[0].code).toBe('unsupported-attribute');
    expect(errors(convert('<Callout type="danger">Text.</Callout>'))[0].path).toBe('/content/0/attrs/attributes/0/value');
  });

  it('retains host-defined targets, empty descriptions, and literal Unicode', () => {
    expect(convert('![](asset:decoration)\n\n[Open](app:guide/intro)\n\n[Download](./reference.pdf)')).toEqual({ ok: true, blocks: [
      { type: 'image', src: 'asset:decoration', alt: '' },
      { type: 'paragraph', text: [{ text: 'Open', link: { url: 'app:guide/intro' } }] },
      { type: 'paragraph', text: [{ text: 'Download', link: { url: './reference.pdf' } }] },
    ] });
    expect(convert('日本語 é 🙂 and `n1<n2`.')).toEqual({ ok: true, blocks: [{ type: 'paragraph', text: [{ text: '日本語 é 🙂 and ' }, { text: 'n1<n2', code: true }, { text: '.' }] }] });
  });

  it('keeps literal diagram settings and omits the authoring XML', () => {
    expect(convert('```drawio png="./a picture.png" alt="  A drawing  " width=640\n<mxfile/>\n```')).toEqual({ ok: true, blocks: [{ type: 'diagram', src: './a picture.png', alt: '  A drawing  ' }] });
  });

  it('excludes only leading document metadata', () => {
    expect(convert('---\ntitle: Metadata\n---\n\nBody.')).toEqual({ ok: true, blocks: [{ type: 'paragraph', text: [{ text: 'Body.' }] }] });
    expect(errors(toBlocks(doc(paragraph('Body'), { type: 'frontmatter', attrs: { value: '---\nx: y\n---' } })))[0]).toMatchObject({ code: 'unsupported-node', path: '/content/1' });
    expect(errors(toBlocks(doc({ type: 'blockquote', content: [{ type: 'frontmatter' }] })))[0]).toMatchObject({ code: 'unsupported-node', path: '/content/0/content/0' });
  });

  it('refuses custom described components until an application adapts them', () => {
    const engine = createEngine([{ name: 'Accordion', title: 'title', body: true }]);
    expect(errors(toBlocks(engine.parse('<Accordion title="Question">\n  Answer.\n</Accordion>').doc))[0]).toMatchObject({ code: 'unsupported-node', nodeType: 'Accordion', path: '/content/0' });
  });

  it('validates malformed documents, lists, and component containers', () => {
    for (const value of [null, [], 'source', { type: 'paragraph' }]) expect(errors(toBlocks(value))[0].code).toBe('invalid-document');
    for (const value of [doc(null), { type: 'doc', content: 'not an array' }, doc({ type: 'paragraph', attrs: null }), doc({ type: 'paragraph', marks: 'bad' })]) expect(errors(toBlocks(value))[0].code).toBe('invalid-node');
    expect(errors(toBlocks(doc({ type: 'taskList', content: [{ type: 'taskItem', content: [paragraph('Task')] }] })))[0].path).toBe('/content/0/content/0/attrs/checked');
    expect(errors(toBlocks(doc({ type: 'orderedList', attrs: { start: 1.5 }, content: [] })))[0].path).toBe('/content/0/attrs/start');
    expect(errors(toBlocks(doc({ type: 'Cards', content: [paragraph('Wrong child')] })))[0].code).toBe('unsupported-node');
    expect(errors(toBlocks(doc({ type: 'Callout', content: [] })))).toHaveLength(2);
  });

  it('rejects merged or ragged tables and block content inside a cell', () => {
    const cell = { type: 'tableHeader', attrs: { align: null, colspan: 2 }, content: [paragraph('A')] };
    const result = toBlocks(doc({ type: 'table', content: [
      { type: 'tableRow', content: [cell] },
      { type: 'tableRow', content: [] },
      { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'blockquote', content: [paragraph('B')] }] }] },
    ] }));
    expect(errors(result).map(item => item.path)).toEqual([
      '/content/0/content/0/content/0/attrs',
      '/content/0/content/1',
      '/content/0/content/2/content/0/content',
    ]);
  });

  it('does not mutate or retain mutable references to the input', () => {
    const original = parse(read('nested.mdx')).doc;
    const before = JSON.stringify(original);
    const freeze = (value: unknown): void => {
      if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    };
    freeze(original);
    const result = toBlocks(original);
    expect(result.ok).toBe(true);
    if (result.ok) result.blocks.splice(0, 1);
    expect(JSON.stringify(original)).toBe(before);
  });

  it('bounds wide, deep, and cyclic input before recursive conversion', () => {
    expect(errors(toBlocks(doc(paragraph('Text')), { maxNodes: 2 }))[0]).toMatchObject({ code: 'limit-exceeded', path: '/content/0/content/0' });
    expect(errors(toBlocks(doc(paragraph('Text')), { maxDepth: 1 }))[0]).toMatchObject({ code: 'limit-exceeded', path: '/content/0/content/0' });
    let nested: unknown = paragraph('End');
    for (let depth = 0; depth < 1_000; depth++) nested = { type: 'blockquote', content: [nested] };
    expect(errors(toBlocks(doc(nested)))[0].code).toBe('limit-exceeded');
    const cycle = { type: 'blockquote', content: [] as unknown[] };
    cycle.content.push(cycle);
    expect(errors(toBlocks(doc(cycle)))[0]).toMatchObject({ code: 'invalid-node', path: '/content/0/content/0' });
    const shared = paragraph('Repeated');
    expect(toBlocks(doc(shared, shared)).ok).toBe(true);
    expect(toBlocks(doc(paragraph('Text')), { maxNodes: 3, maxDepth: 2 }).ok).toBe(true);
    expect(errors(toBlocks(doc({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: Array.from({ length: 10 }, () => ({ type: 'bold' })) }] }), { maxNodes: 5 }))[0].code).toBe('limit-exceeded');
    expect(errors(toBlocks(doc({ type: 'Cards', attrs: { attributes: Array.from({ length: 10 }, () => ({ type: 'mdxJsxAttribute', name: 'extra', value: 'x' })) } }), { maxNodes: 5 }))[0].code).toBe('limit-exceeded');
    for (const maxDepth of [0, -1, 257, 1.5, Infinity]) expect(() => toBlocks(doc(), { maxDepth })).toThrow(RangeError);
    for (const maxNodes of [0, -1, 1.5, Infinity]) expect(() => toBlocks(doc(), { maxNodes })).toThrow(RangeError);
  });
});
