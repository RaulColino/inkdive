import { unified } from 'unified';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import type { Attribute } from './attributes';

export type Tree = { type: string; children?: Tree[]; position?: { start: Point; end: Point }; [key: string]: any };
interface Point { offset: number; line: number; column: number }

/** How a file writes the things Markdown can write in several ways, so edited blocks match the rest. */
export interface Style {
  bullet: '-' | '*' | '+'; ordered: '.' | ')'; increment: boolean;
  emphasis: '*' | '_'; strong: '*' | '_'; fence: '`' | '~';
  rule: '-' | '*' | '_'; quote: '"' | "'"; alignTables: boolean;
}
const defaults: Style = { bullet: '-', ordered: '.', increment: true, emphasis: '*', strong: '*', fence: '`', rule: '-', quote: '"', alignTables: false };

const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMdx).use(remarkFrontmatter, ['yaml']).freeze();
export const readTree = (source: string) => reader.parse(source) as unknown as Tree;

/** Take each choice from its first use in the file. */
export function detectStyle(tree: Tree, source: string): Style {
  const found: Partial<Style> = {};
  const set = <K extends keyof Style>(key: K, value: Style[K]) => { if (found[key] === undefined) found[key] = value; };
  const visit = (node: Tree) => {
    const at = node.position?.start.offset ?? -1, first = source[at], text = () => source.slice(at, node.position!.end.offset);
    if (at >= 0) {
      if (node.type === 'emphasis' && (first === '*' || first === '_')) set('emphasis', first);
      if (node.type === 'strong' && (first === '*' || first === '_')) set('strong', first);
      if (node.type === 'code' && (first === '`' || first === '~')) set('fence', first);
      if (node.type === 'thematicBreak' && (first === '-' || first === '*' || first === '_')) set('rule', first);
      if (node.type === 'list' && !node.ordered && (first === '-' || first === '*' || first === '+')) set('bullet', first);
      if (node.type === 'list' && node.ordered) {
        const numbers = node.children!.map(item => source.slice(item.position!.start.offset).match(/^(\d+)([.)])/));
        if (numbers[0]) set('ordered', numbers[0][2] as '.' | ')');
        if (numbers.length > 1 && numbers[0] && numbers[1]) set('increment', numbers[0][1] !== numbers[1][1]);
      }
      if (node.type === 'table') set('alignTables', new Set(text().split('\n').map(line => line.trim().length)).size === 1);
      if (node.type.startsWith('mdxJsx')) {
        const quote = text().match(/^<[^>]*?=(["'])/);
        if (quote) set('quote', quote[1] as '"' | "'");
      }
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  return { ...defaults, ...found };
}

function openingTag(node: Tree, preferred: Style['quote']): string {
  const attributes = (node.attributes as Attribute[]).map(item => {
    if (item.type === 'mdxJsxExpressionAttribute') return '{' + item.value + '}';
    if (item.value === null) return item.name;
    if (typeof item.value === 'object') return item.name + '={' + item.value.value + '}';
    const other = preferred === '"' ? "'" : '"', quote = item.value.includes(preferred) && !item.value.includes(other) ? other : preferred;
    // Attributes decode character references, so a literal one needs its & escaped.
    const text = item.value.replace(/&(?=#?\w+;)/g, '&amp;').replaceAll(quote, quote === '"' ? '&quot;' : '&#39;');
    return item.name + '=' + quote + text + quote;
  });
  return '<' + [node.name, ...attributes].join(' ');
}
const writers = new Map<string, (tree: Tree) => string>();
/** `raw` nodes carry finished source; `kind` is the type of block they stand for. */
export function writer(style: Style): (tree: Tree) => string {
  const key = JSON.stringify(style), existing = writers.get(key);
  if (existing) return existing;
  const raw = (node: { value: string }) => node.value;
  // Only the known components reach this. Every other element is written from its source.
  const flowElement = (node: Tree, _: unknown, state: any, info: object) => {
    const open = openingTag(node, style.quote);
    if (!node.children!.length) return open + ' />';
    const exit = state.enter(node.type), content = state.containerFlow(node, info);
    exit();
    return open + '>\n' + state.indentLines(content, (line: string, _: number, blank: boolean) => (blank ? '' : '  ') + line) + '\n</' + node.name + '>';
  };
  const textElement = (node: Tree, _: unknown, state: any, info: object) => {
    const exit = state.enter(node.type), content = state.containerPhrasing(node, { ...info, before: '>', after: '<' });
    exit();
    return openingTag(node, style.quote) + '>' + content + '</' + node.name + '>';
  };
  const kind = (node: Tree) => node.type === 'raw' ? node.kind : node.type;
  const processor = unified()
    .use(remarkGfm, { tablePipeAlign: style.alignTables })
    .use(remarkMdx)
    .use(remarkStringify, {
      bullet: style.bullet, bulletOther: style.bullet === '-' ? '*' : '-', bulletOrdered: style.ordered, incrementListMarker: style.increment,
      emphasis: style.emphasis, strong: style.strong, fence: style.fence, fences: true, rule: style.rule, listItemIndent: 'one', resourceLink: true,
      handlers: { raw, mdxJsxFlowElement: flowElement, mdxJsxTextElement: textElement } as never,
      join: [(left, right, parent) => {
        if ((parent as unknown as Tree).tight) return 0;
        const a = kind(left as unknown as Tree), b = kind(right as unknown as Tree);
        // Never let two paragraphs, or two lists, run into each other.
        return a === b && (a === 'paragraph' || a === 'list') ? 1 : undefined;
      }],
    }).freeze();
  const write = (tree: Tree) => processor.stringify(tree as never).replace(/\n$/, '');
  writers.set(key, write);
  return write;
}
