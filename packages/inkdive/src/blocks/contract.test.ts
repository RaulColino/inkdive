import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../engine';
import { settingOf } from '../engine/diagrams';
import type { JSONContent } from '@tiptap/core';
import { BLOCK_FORMAT_VERSION, blockTypes } from './index';
import type { Block } from './index';

const directory = fileURLToPath(new URL('../../contract/blocks/v1/fixtures/', import.meta.url));
const json = <T>(name: string): T => JSON.parse(readFileSync(join(directory, name), 'utf8'));
const source = (name: string) => readFileSync(join(directory, name), 'utf8');
const manifest = json<{
  formatVersion: number;
  producerCases: { name: string; source: string; blocks: string }[];
  invalidBlocks: string;
  readerCases: string;
  unsupportedSource: string;
  provenance: string;
}>('manifest.json');
const invalid = json<{ name: string; blocks: unknown[]; fallbacks: string[]; check: string }[]>(manifest.invalidBlocks);
const readerCases = json<{
  name: string; blocks: unknown[]; fallbacks: string[]; readableText: string[]; links?: { path: string; url: string }[];
}[]>(manifest.readerCases);
const producerCases = manifest.producerCases.map(item => ({ ...item, value: json<Block[]>(item.blocks) }));

/** Visit every block boundary, including the children of individual cards and tabs. */
function* blocksIn(blocks: Block[]): Generator<Block> {
  for (const block of blocks) {
    yield block;
    switch (block.type) {
      case 'quote': case 'callout': yield* blocksIn(block.blocks); break;
      case 'list': for (const item of block.items) yield* blocksIn(item); break;
      case 'checklist': for (const item of block.items) yield* blocksIn(item.blocks); break;
      case 'cards': for (const card of block.cards) yield* blocksIn(card.blocks); break;
      case 'tabs': for (const tab of block.tabs) yield* blocksIn(tab.blocks); break;
    }
  }
}

/** Relational constraints that a structural TypeScript type cannot express. */
function invariantFailures(block: Block): string[] {
  const failures: string[] = [];
  if (block.type === 'list' && block.start !== undefined && !Number.isInteger(block.start)) failures.push('integer-start');
  if ((block.type === 'image' || block.type === 'diagram') && !block.src.length) failures.push('nonempty-source');
  if (block.type === 'table' && (!block.header.length || block.align.length !== block.header.length || block.rows.some(row => row.length !== block.header.length))) failures.push('rectangular-table');
  return failures;
}

const pointer = (value: unknown, path: string): unknown => path.split('/').slice(1).reduce<unknown>((current, part) => {
  if (!current || typeof current !== 'object') return undefined;
  return (current as Record<string, unknown>)[part.replace(/~1/g, '/').replace(/~0/g, '~')];
}, value);

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(stringsIn) : [];
}

/** Authoring targets come from the engine, without a database or route resolver. */
function sourceTargets(node: JSONContent): string[] {
  const targets: string[] = [];
  if (node.type === 'image' && typeof node.attrs?.src === 'string') targets.push(node.attrs.src);
  if (node.type === 'drawio') {
    const png = settingOf(node.attrs?.meta, 'png');
    if (png) targets.push(png);
  }
  if (node.type === 'Card') {
    const attributes = node.attrs?.attributes as { type: string; name: string; value: unknown }[] | undefined;
    const href = attributes?.find(item => item.type === 'mdxJsxAttribute' && item.name === 'href')?.value;
    if (typeof href === 'string') targets.push(href);
  }
  for (const mark of node.marks ?? []) if (mark.type === 'link' && typeof mark.attrs?.href === 'string') targets.push(mark.attrs.href);
  return targets.concat((node.content ?? []).flatMap(sourceTargets));
}

function publishedTargets(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const item = value as Record<string, unknown>;
  const own = [item.src, item.url].filter((target): target is string => typeof target === 'string');
  return own.concat(Object.values(item).flatMap(publishedTargets));
}

describe('the version 1 block contract', () => {
  it('ships a complete manifest without orphaned fixtures', () => {
    expect(manifest.formatVersion).toBe(BLOCK_FORMAT_VERSION);
    expect(new Set(manifest.producerCases.map(item => item.name)).size).toBe(manifest.producerCases.length);
    const listed = ['manifest.json', ...manifest.producerCases.flatMap(item => [item.source, item.blocks]), manifest.invalidBlocks, manifest.readerCases, manifest.unsupportedSource, manifest.provenance];
    expect(readdirSync(directory).sort()).toEqual(listed.sort());
    const provenance = json<{ formatVersion: number; authority: string; parser: { repository: string; commit: string } }>(manifest.provenance);
    expect(provenance.formatVersion).toBe(BLOCK_FORMAT_VERSION);
    expect(provenance.parser.commit).toMatch(/^[a-f0-9]{40}$/);
    expect(provenance.authority).toBe('Inkdive blocks version 1');
    expect(provenance.parser.repository).toBe('inkdive');
  });

  it('checks valid and malformed JSON shapes against the actual public types', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'inkdive-block-types-'));
    try {
      const contract = fileURLToPath(new URL('./index.ts', import.meta.url));
      const lines = [`import type { Block } from ${JSON.stringify(contract)};`];
      for (const [index, fixture] of producerCases.entries()) lines.push(`const valid${index}: Block[] = ${JSON.stringify(fixture.value)};`);
      for (const [index, fixture] of invalid.filter(item => item.check === 'types').entries()) {
        lines.push(`// @ts-expect-error ${fixture.name}`, `const invalid${index}: Block[] = ${JSON.stringify(fixture.blocks)};`);
      }
      lines.push(`const kinds: Record<Block['type'], true> = ${JSON.stringify(Object.fromEntries(blockTypes.map(type => [type, true])))};`);
      lines.push("const relativeLink: Block = { type: 'paragraph', text: [{ text: 'Open', link: { url: './guide.mdx' } }] };");
      lines.push("const localAsset: Block = { type: 'image', src: 'asset:decoration', alt: '' };");
      lines.push('// @ts-expect-error application block types are outside the portable core', "const appBlock: Block = { type: 'app.download', recordId: 'item' };");
      writeFileSync(join(temporary, 'examples.ts'), lines.join('\n') + '\n');
      writeFileSync(join(temporary, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { noEmit: true, strict: true, skipLibCheck: true, allowImportingTsExtensions: true, module: 'ESNext', moduleResolution: 'Bundler', target: 'ES2022', types: [] },
        files: ['examples.ts'],
      }));
      const tsc = join(dirname(fileURLToPath(import.meta.resolve('typescript/package.json'))), 'bin/tsc');
      const checked = spawnSync(process.execPath, [tsc, '-p', join(temporary, 'tsconfig.json')], { encoding: 'utf8' });
      expect(checked.error).toBeUndefined();
      expect(checked.status, checked.stdout + checked.stderr).toBe(0);
    } finally { rmSync(temporary, { recursive: true, force: true }); }
  });

  it('covers every portable block kind without a host registry', () => {
    const blocks = producerCases.flatMap(item => [...blocksIn(item.value)]);
    expect([...new Set(blocks.map(block => block.type))].sort()).toEqual([...blockTypes].sort());
    expect([...new Set(blocks.flatMap(block => block.type === 'heading' ? [block.level] : []))].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...new Set(blocks.flatMap(block => block.type === 'callout' ? [block.kind] : []))].sort()).toEqual(['error', 'info', 'success', 'warn']);
    expect(blockTypes).toHaveLength(13);
    expect(blocks.some(block => block.type === 'image' && block.alt === '')).toBe(true);
    for (const block of blocks) {
      expect(invariantFailures(block), JSON.stringify(block)).toEqual([]);
    }
  });

  it('records semantic invalid cases separately from structural type errors', () => {
    for (const fixture of invalid) {
      expect(fixture.fallbacks).toEqual(['/0']);
      if (fixture.check !== 'types') expect(invariantFailures(fixture.blocks[0] as Block)).toContain(fixture.check);
    }
  });

  for (const fixture of producerCases) it(`reads the authoring source for ${fixture.name} without losing it`, () => {
    const text = source(fixture.source), parsed = parse(text);
    expect(serialize(parsed.doc, parsed.snapshot)).toBe(text);
    const preserved = new Set(['mdxjsEsm', 'mdxFlowExpression', 'mdxJsxFlowElement', 'verbatim', 'inlineSource']);
    const walk = (node: { type?: string; content?: unknown[] }): void => {
      expect(preserved.has(node.type ?? ''), fixture.name + ': ' + node.type).toBe(false);
      for (const child of node.content ?? []) walk(child as typeof node);
    };
    walk(parsed.doc);
  });

  it('retains the document image sources and link targets without application mapping', () => {
    for (const fixture of producerCases) {
      const doc = parse(source(fixture.source)).doc;
      expect(publishedTargets(fixture.value).sort(), fixture.name).toEqual(sourceTargets(doc).sort());
    }
    const last = producerCases.find(item => item.name === 'all-blocks')!.value.at(-1);
    expect(last).toEqual({ type: 'paragraph', text: [{ text: 'Download the reference', link: { url: './reference.pdf' } }] });
  });

  it('keeps front matter outside the portable body', () => {
    const fixture = producerCases.find(item => item.name === 'metadata')!;
    expect(parse(source(fixture.source)).doc.content?.[0].type).toBe('frontmatter');
    expect(fixture.value.map(block => block.type)).toEqual(['heading', 'paragraph']);
  });

  it('keeps forward-compatibility examples concrete at every nested block boundary', () => {
    for (const fixture of readerCases) {
      expect(new Set(fixture.fallbacks).size).toBe(fixture.fallbacks.length);
      for (const path of fixture.fallbacks) {
        const target = pointer(fixture.blocks, path);
        expect(target, fixture.name + ': ' + path).toBeTypeOf('object');
        expect(target).toHaveProperty('type');
      }
      for (const text of fixture.readableText) expect(stringsIn(fixture.blocks)).toContain(text);
      for (const link of fixture.links ?? []) expect(pointer(fixture.blocks, link.path)).toEqual({ url: link.url });
    }
    const nested = readerCases.find(item => item.name === 'unknown-nested-blocks')!;
    expect(nested.blocks.map(block => (block as { type: string }).type).sort()).toEqual(['list', 'checklist', 'quote', 'callout', 'cards', 'tabs'].sort());
    expect(nested.fallbacks).toHaveLength(6);
  });

  it('shows why unsupported MDX must be rejected before publication', () => {
    const cases = json<{ name: string; source: string; preservedTypes?: string[]; syntaxError?: boolean }[]>(manifest.unsupportedSource);
    for (const fixture of cases) {
      if (fixture.syntaxError) { expect(() => parse(fixture.source), fixture.name).toThrow(); continue; }
      const seen = new Set<string>();
      const walk = (node: { type?: string; content?: unknown[] }): void => {
        if (node.type) seen.add(node.type);
        for (const child of node.content ?? []) walk(child as typeof node);
      };
      walk(parse(fixture.source).doc);
      for (const type of fixture.preservedTypes ?? []) expect(seen.has(type), fixture.name + ': ' + type).toBe(true);
    }
  });
});
