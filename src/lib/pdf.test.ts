import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { createPdf, pdfDefinition, pdfFilename } from './pdf';
import { flow, ink, printable, px } from './pdf-style';

const preview = vi.hoisted(() => vi.fn(async () => ({ src: 'data:image/png;base64,diagram', width: 400 })));
vi.mock('inkdive/app', async importOriginal => ({ ...await importOriginal<typeof import('inkdive/app')>(), drawPreview: preview }));
const options = (source: string) => ({ title: 'Export test', source, loadImage: vi.fn(), drawio: '/drawio/index.html' });

it('exports rich content and every tab while omitting metadata and imports', async () => {
  const definition = await pdfDefinition(options(`---\ntitle: Hidden metadata\n---\n\nimport Example from './Example';\n\n# Heading\n\n**Bold** and [a link](https://example.com).\n\n3. Three\n4. Four\n\n| Name | Value |\n| --- | --- |\n| First | Second |\n\n<Tabs items={["First tab", "Second tab"]}>\n<Tab>First content</Tab>\n<Tab>Second content</Tab>\n</Tabs>\n\n<Unknown value={42} />\n`));
  const content = JSON.stringify(definition.content);
  expect(content).toContain('Heading');
  expect(content).toContain('"bold":true');
  expect(content).toContain('"link":"https://example.com"');
  expect(content).toContain('"start":3');
  expect(content).toContain('"headerRows":1');
  for (const text of ['First tab', 'Second tab', 'First content', 'Second content', '<Unknown value={42} />']) expect(content).toContain(text);
  expect(content).not.toContain('Hidden metadata');
  expect(content).not.toContain("import Example");
});

it('renders diagrams in light mode as high-resolution images', async () => {
  const definition = await pdfDefinition(options('```drawio width=200\n<mxfile><diagram/></mxfile>\n```\n'));
  expect(preview).toHaveBeenCalledWith('/drawio/index.html', '<mxfile><diagram/></mxfile>', false, 'png');
  expect(JSON.stringify(definition.content)).toContain('data:image/png;base64,diagram');
  // As wide as in the editor, relative to the text.
  expect(definition.content).toMatchObject([{ fit: [px(200), 650] }]);
});

it('creates a real multipage PDF with embedded fonts', async () => {
  const pdf = await createPdf(options('# Café — résumé\n\n⌘S and ⌃C\n\n✔ Done\n\n- [x] Checked\n- [ ] Open\n\n```ts\nconst code = true;\n```\n\n' + Array.from({ length: 100 }, (_, i) => `Paragraph ${i + 1}. This is a long document with selectable text and pagination.\n\n`).join('')));
  const text = new TextDecoder().decode(await pdf.arrayBuffer());
  expect(text.startsWith('%PDF-')).toBe(true);
  expect(text).toContain('%%EOF');
  expect((text.match(/\/Type \/Page\b/g) || []).length).toBeGreaterThan(1);
  expect((text.match(/\/FontFile2/g) || []).length).toBeGreaterThanOrEqual(4);
});

it('names downloads after the document without including its folders', () => {
  expect(pdfFilename('guides/getting-started.mdx')).toBe('getting-started.pdf');
  expect(pdfFilename('docs/Release v1.2.md')).toBe('Release v1.2.pdf');
});

it('keeps a title-only document on its first page', async () => {
  const pdf = await createPdf(options('# Just a title\n'));
  const text = new TextDecoder().decode(await pdf.arrayBuffer());
  expect((text.match(/\/Type \/Page\b/g) || []).length).toBe(1);
});

/** All parts of a definition that have the given property. */
const having = (value: unknown, key: string): Record<string, any>[] => !value || typeof value !== 'object' ? []
  : [...(key in value ? [value as Record<string, any>] : []), ...Object.values(value).flatMap(child => having(child, key))];

it('uses the colors of the light theme of the editor', () => {
  const styles = readFileSync('packages/inkdive/src/styles.css', 'utf8');
  const theme = Object.fromEntries([...styles.match(/\[data-theme=light\]\{([^}]+)\}/)![1].matchAll(/--ink-([\w-]+):([^;]+);/g)].map(([, name, value]) => [name, value]));
  for (const [name, color] of Object.entries(ink)) expect([name, theme[name]]).toEqual([name, color]);
});

it('formats each run of text itself, because pdfmake drops the formatting of nested text', async () => {
  const { content } = await pdfDefinition(options('Some **bold**, *italic*, ~~old~~ and `code`, [away](https://example.com) and [**near**](./page.mdx).\n'));
  const runs = (content as unknown as { text: Record<string, unknown>[] }[])[0].text, run = (text: string) => runs.find(run => run.text === text);
  expect(runs.every(run => typeof run.text === 'string')).toBe(true);
  expect(run('bold')).toMatchObject({ bold: true, color: ink.strong });
  expect(run('italic')).toMatchObject({ italics: true });
  expect(run('old')).toMatchObject({ decoration: 'lineThrough' });
  expect(run('code')).toMatchObject({ font: 'Mono', background: ink['code-bg'] });
  expect(run('away')).toMatchObject({ link: 'https://example.com', color: ink.link, decoration: 'underline' });
  // Links to other pages look like links, but lead nowhere outside the project.
  expect(run('near')).toMatchObject({ bold: true, decoration: 'underline' });
  expect(run('near')).not.toHaveProperty('link');
});

it('draws callouts, cards and code as panels like those in the editor', async () => {
  const { content } = await pdfDefinition(options('<Callout type="warn" title="Careful">\n  Text.\n</Callout>\n\n<Cards>\n  <Card title="One" href="">First.</Card>\n  <Card title="Two" href="">Second.</Card>\n  <Card title="Three" href="">Third.</Card>\n</Cards>\n\n```ts\nconst code = true;\n```\n'));
  const [callout, cards, code] = content as unknown[];
  expect(having(callout, 'fillColor').some(cell => cell.fillColor === ink['callout-bg'])).toBe(true);
  expect(having(callout, 'svg')[0].svg).toContain(ink.warn);
  // Two cards in a row, with a gap between them.
  expect(having(cards, 'table').map(({ table }) => table.widths.length)).toEqual([3, 3]);
  expect(having(code, 'fillColor').some(cell => cell.fillColor === ink.panel)).toBe(true);
  expect(JSON.stringify(code)).toContain('"text":"ts"');
});

it('collapses margins between blocks', () => {
  const { stack, top, bottom } = flow([{ node: { text: 'a' }, top: 20, bottom: 24 }, { node: { text: 'b' }, top: 13, bottom: 5 }]);
  expect(stack.map(node => (node.margin as number[])[1])).toEqual([0, px(24)]);
  expect([top, bottom]).toEqual([20, 5]);
});

it('falls back to a font that has the characters', () => {
  expect(printable('Привет K', 'Serif')).toEqual([{ text: 'Привет', font: 'Text' }, { text: ' K' }]);
  expect(printable('⌘K ☑', 'Mono')).toEqual([{ text: '⌘', font: 'Text' }, { text: 'K ' }, { text: '☑', font: 'Symbols' }]);
  expect(printable('soft\u00adhyphen', 'Text')).toEqual([{ text: 'softhyphen' }]);
});

it('does not leave the end of a code panel alone on a page', async () => {
  const code = Array.from({ length: 45 }, (_, i) => `line ${i}`).join('\n');
  // Whatever the position of the code, its last lines and the bottom of its panel are on the same page.
  const definition = await pdfDefinition(options('```\n' + code + '\n```\n'));
  const [end] = having(definition.content, 'headlineLevel');
  expect(end.text).toEqual([{ text: 'line 42\nline 43\nline 44' }]);
  const container = (following: number, next: number) => ({ getFollowingNodesOnPage: () => Array(following), getNodesOnNextPage: () => Array(next) });
  const breaks = definition.pageBreakBefore as unknown as (node: object, container: object) => boolean;
  expect(breaks({ headlineLevel: 7 }, container(0, 1))).toBe(true);
  expect(breaks({ headlineLevel: 7 }, container(1, 1))).toBe(false);
});
