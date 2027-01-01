import type { JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { findAttribute, staticList, staticText } from './attributes';
import type { Attribute } from './attributes';
import { hasLine } from './components';
import type { Specs } from './components';
import { detectStyle, readTree } from './style';
import type { Style, Tree } from './style';

/** What serialization needs to give back the source of every block that did not change. */
export interface Snapshot {
  source: string;
  /** Byte order mark, when the file starts with one. */
  mark: string;
  blocks: Array<{ key: string; type: string; source: string }>;
  gaps: string[];
  leading: string;
  trailing: string;
  /** Source of blocks inside lists, quotes, and components. */
  nested: Map<string, string>;
  style: Style;
  definitions: boolean;
  crlf: boolean;
  written: Map<string, string>;
}
export interface Language { specs: Specs; schema: Schema }
export const keyOf = (node: JSONContent) => JSON.stringify(node);
const normalize = (schema: Schema, node: JSONContent) => {
  const result = schema.nodeFromJSON(node);
  result.check();
  return result.toJSON() as JSONContent;
};

/** This part has no lossless visual form, so the block around it is kept as source. */
class Unsupported extends Error {}
interface Context extends Language { source: string; quoted: boolean; nested?: Array<[JSONContent, string]> }
type Marks = NonNullable<JSONContent['marks']>;

/** A node's own source, without the indentation that its containers add. */
function rawSource(node: Tree, { source, quoted }: Context, inline = false): string {
  if (!node.position) throw new Unsupported();
  const { start, end } = node.position, text = source.slice(start.offset, end.offset);
  if (!text.includes('\n')) return text;
  if (quoted) throw new Unsupported();
  return inline ? text.replace(/\n[ \t]+/g, '\n') : text.replace(new RegExp(`\\n[ \\t]{1,${start.column - 1 || 1}}`, 'g'), start.column > 1 ? '\n' : '$&');
}

function inlineContent(nodes: Tree[], context: Context, marks: Marks = []): JSONContent[] {
  const leaf = (node: JSONContent): JSONContent => marks.length ? { ...node, marks } : node;
  const within = (node: Tree, mark: Marks[number]) => inlineContent(node.children!, context, [...marks, mark]);
  return nodes.flatMap((node): JSONContent[] => {
    switch (node.type) {
      case 'text': return node.value ? [leaf({ type: 'text', text: node.value.replace(/[ \t]*\n[ \t]*/g, ' ') })] : [];
      case 'inlineCode': return node.value ? [{ type: 'text', text: node.value.replace(/\n/g, ' '), marks: [...marks, { type: 'code' }] }] : [];
      case 'emphasis': return within(node, { type: 'italic' });
      case 'strong': return within(node, { type: 'bold' });
      case 'delete': return within(node, { type: 'strike' });
      case 'break': return [leaf({ type: 'hardBreak' })];
      case 'image': return [leaf({ type: 'image', attrs: { src: node.url, alt: node.alt || null, title: node.title ?? null } })];
      case 'link': {
        // Some bare email addresses are found after parsing and have no position.
        const bare = !node.position || context.source[node.position.start.offset] !== '[';
        return within(node, { type: 'link', attrs: { href: node.url, title: node.title ?? null, bare } });
      }
      default: return [leaf({ type: 'inlineSource', attrs: { value: rawSource(node, context, true) } })];
    }
  });
}

/** `<Card>text</Card>` on its own line parses as a paragraph around a component. Treat it as the block it renders as. */
function unwrap(nodes: Tree[], specs: Specs): Tree[] {
  return nodes.flatMap(node => {
    if (node.type !== 'paragraph') return [node];
    const parts = node.children!.filter(child => child.type !== 'text' || child.value.trim());
    if (!parts.length || !parts.every(child => child.type === 'mdxJsxTextElement' && specs.has(child.name))) return [node];
    return parts.map(child => ({ ...child, type: 'mdxJsxFlowElement', inline: true, children: child.children!.length ? [{ type: 'paragraph', children: child.children, position: child.position }] : [] }));
  });
}

function component(node: Tree, context: Context, label?: string): JSONContent {
  const { specs } = context, spec = specs.get(node.name);
  if (!spec) throw new Unsupported();
  const attributes: Attribute[] = node.attributes.map((item: any) => item.type === 'mdxJsxAttribute'
    ? { type: item.type, name: item.name, value: item.value && typeof item.value === 'object' ? { type: item.value.type, value: item.value.value } : item.value ?? null }
    : { type: item.type, value: item.value });
  const children = unwrap(node.children!, specs);
  if (spec.child) {
    if (!children.every(child => child.type === 'mdxJsxFlowElement' && child.name === spec.child)) throw new Unsupported();
    const labels = spec.labels && findAttribute(attributes, spec.labels);
    const names = labels ? staticList(labels) : undefined;
    if (labels && names?.length !== children.length) throw new Unsupported();
    const tight = children.every((child, index) => !index || child.position!.start.line - children[index - 1].position!.end.line <= 1);
    return { type: spec.name, attrs: { attributes, tight }, content: children.map((child, index) => component(child, context, names?.[index])) };
  }
  let title = label;
  const line = hasLine(specs, spec), titleAttribute = line && findAttribute(attributes, spec.title ?? 'value');
  if (title === undefined && titleAttribute) {
    title = staticText(titleAttribute);
    if (title === undefined) throw new Unsupported();
  }
  if (title && /[\r\n]/.test(title)) throw new Unsupported();
  let form = node.inline ? 'inline' : 'block', body = blocks(children, context);
  if (!children.length && spec.bodyAttribute) {
    const attribute = findAttribute(attributes, spec.bodyAttribute), text = staticText(attribute);
    if (attribute) {
      if (!text || /[\r\n]/.test(text)) throw new Unsupported();
      form = 'attribute';
      body = [{ type: 'paragraph', content: [{ type: 'text', text }] }];
    }
  }
  return {
    type: spec.name, attrs: { attributes, form },
    content: [
      ...line ? [{ type: 'mdxInlineRegion', ...title && { content: [{ type: 'text', text: title }] } }] : [],
      { type: 'mdxBlockRegion', content: body.length ? body : [{ type: 'paragraph' }] },
    ],
  };
}

function convert(node: Tree, context: Context): JSONContent {
  const children = node.children || [];
  switch (node.type) {
    case 'paragraph': return { type: 'paragraph', content: inlineContent(children, context) };
    case 'heading': return { type: 'heading', attrs: { level: node.depth }, content: inlineContent(children, context) };
    case 'thematicBreak': return { type: 'horizontalRule' };
    // The line break after an alert marker such as [!NOTE] has a meaning, and the visual editor would lose it.
    case 'blockquote': if (/^>[ \t]*\[!\w+\]/.test(context.source.slice(node.position!.start.offset))) throw new Unsupported();
      return { type: 'blockquote', content: blocks(children, { ...context, quoted: true }) };
    case 'code': if (node.lang === 'drawio') return { type: 'drawio', attrs: { value: node.value, meta: node.meta ?? null } };
      return { type: 'codeBlock', attrs: { language: node.lang ?? null, meta: node.meta ?? null }, content: node.value ? [{ type: 'text', text: node.value }] : [] };
    case 'list': {
      const checks = children.filter(item => typeof item.checked === 'boolean').length;
      if (checks && (checks < children.length || node.ordered)) throw new Unsupported();
      const items = children.map((item): JSONContent => {
        const content = blocks(item.children!, context);
        if (content.length && content[0].type !== 'paragraph') throw new Unsupported();
        return { type: checks ? 'taskItem' : 'listItem', attrs: { spread: !!item.spread, ...checks && { checked: item.checked } }, content: content.length ? content : [{ type: 'paragraph' }] };
      });
      return { type: checks ? 'taskList' : node.ordered ? 'orderedList' : 'bulletList', attrs: { spread: !!node.spread, ...node.ordered && { start: node.start ?? 1 } }, content: items };
    }
    case 'table': {
      const width = children[0].children!.length;
      if (children.some(row => row.children!.length > width)) throw new Unsupported();
      return {
        type: 'table',
        content: children.map((row, line) => ({
          type: 'tableRow',
          content: Array.from({ length: width }, (_, column) => ({
            type: line ? 'tableCell' : 'tableHeader', attrs: { align: node.align?.[column] ?? null },
            content: [{ type: 'paragraph', content: inlineContent(row.children![column]?.children || [], context) }],
          })),
        })),
      };
    }
    case 'mdxJsxFlowElement': return component(node, context);
    default: throw new Unsupported();
  }
}
function block(node: Tree, context: Context): JSONContent {
  try {
    const result = convert(node, context);
    // The schema has the last word: a block it would reject or repair is kept as source instead.
    normalize(context.schema, { type: 'doc', content: [result] });
    return result;
  } catch (error) {
    if (!(error instanceof Unsupported) && !(error instanceof RangeError)) throw error;
    const type = node.type === 'yaml' ? 'frontmatter' : ['mdxjsEsm', 'mdxFlowExpression', 'mdxJsxFlowElement'].includes(node.type) ? node.type : 'verbatim';
    return { type, attrs: { value: rawSource(node, context) } };
  }
}
function blocks(nodes: Tree[], context: Context): JSONContent[] {
  return unwrap(nodes, context.specs).map(node => {
    const result = block(node, context);
    if (context.nested && !node.inline) try { context.nested.push([result, rawSource(node, context)]); } catch { /* It is rewritten if its container changes. */ }
    return result;
  });
}

/** Parse only the normalized document structure, without snapshot or style metadata. */
export function parseDoc(language: Language, input: string): JSONContent {
  const crlf = /\r\n/.test(input) && !/[^\r]\n/.test(input);
  const mark = input.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = input.slice(mark.length);
  const source = crlf ? text.replace(/\r\n/g, '\n') : text;
  const tree = readTree(source);
  const context: Context = { ...language, source, quoted: false };
  const content = unwrap(tree.children!, language.specs).map(node => normalize(language.schema, block(node, context)));
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

export function parseWith(language: Language, input: string): { doc: JSONContent; snapshot: Snapshot } {
  // Offsets are simpler with one kind of line ending. The original is restored when writing.
  const crlf = /\r\n/.test(input) && !/[^\r]\n/.test(input);
  // The parser skips a byte order mark without counting it, which would shift every offset.
  const mark = input.startsWith('\uFEFF') ? '\uFEFF' : '', text = input.slice(mark.length);
  const source = crlf ? text.replace(/\r\n/g, '\n') : text;
  const tree = readTree(source), nested: Array<[JSONContent, string]> = [];
  const context: Context = { ...language, source, quoted: false, nested };
  const content: JSONContent[] = [], originals: Snapshot['blocks'] = [], gaps: string[] = [];
  let end = 0, leading = '';
  // Components that share one paragraph are separate blocks, each with its own source.
  for (const node of unwrap(tree.children!, language.specs)) {
    const { start, end: stop } = node.position!, result = normalize(language.schema, block(node, context));
    if (originals.length) gaps.push(source.slice(end, start.offset)); else leading = source.slice(0, start.offset);
    content.push(result);
    originals.push({ key: keyOf(result), type: result.type!, source: source.slice(start.offset, stop.offset) });
    end = stop.offset;
  }
  return {
    doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] },
    snapshot: {
      source: input, mark, blocks: originals, gaps, leading, trailing: source.slice(end), crlf, style: detectStyle(tree, source),
      definitions: /^[ \t>]*\[[^\]]+\]:/m.test(source), written: new Map(),
      nested: new Map(nested.map(([node, text]) => [keyOf(language.schema.nodeFromJSON(node).toJSON()), text])),
    },
  };
}
