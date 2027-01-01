import { staticList, staticText } from '../engine/attributes';
import type { Attribute } from '../engine/attributes';
import { settingOf } from '../engine/diagrams';
import type { Alignment, Block, CalloutKind, Text, TextRun } from './index';

export type ConversionProblemCode =
  | 'invalid-document' | 'invalid-node' | 'unsupported-node' | 'unsupported-mark'
  | 'unsupported-attribute' | 'inline-image' | 'missing-diagram-picture' | 'limit-exceeded';

export interface ConversionProblem {
  code: ConversionProblemCode;
  /** JSON Pointer into the input document. The root is the empty string. */
  path: string;
  /** Default English diagnostic. Applications can translate using code and path. */
  message: string;
  nodeType?: string;
}

export interface ConversionOptions {
  /** Input-node depth, including inline and component wrappers. Default 64; maximum 256. */
  maxDepth?: number;
  /** Node, mark, and component-attribute occurrences, including the document. Default 10,000. */
  maxNodes?: number;
}

export type ConversionResult =
  | { ok: true; blocks: Block[]; problems?: never }
  | { ok: false; problems: ConversionProblem[]; blocks?: never };

interface Node {
  type: string;
  attrs?: Record<string, unknown>;
  content?: unknown[];
  marks?: unknown[];
  text?: unknown;
}
interface Located { node: Node; path: string }
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const calloutKinds = new Set<CalloutKind>(['info', 'warn', 'error', 'success']);
const alignment = (value: unknown): value is Alignment => value === null || value === 'left' || value === 'center' || value === 'right';

/**
 * Project an engine document into portable blocks. Never evaluates MDX, resolves
 * assets, follows links, or mutates the input. Failure exposes no partial body.
 * Parse source with inkdive/engine first; syntax errors belong to that parser.
 */
export function toBlocks(document: unknown, options: ConversionOptions = {}): ConversionResult {
  const maxDepth = options.maxDepth ?? 64, maxNodes = options.maxNodes ?? 10_000;
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 1 || maxDepth > 256) throw new RangeError('Inkdive: maxDepth must be an integer from 1 to 256.');
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 1) throw new RangeError('Inkdive: maxNodes must be a positive safe integer.');
  const problems: ConversionProblem[] = [];
  const problem = (code: ConversionProblemCode, path: string, message: string, nodeType?: string) => {
    problems.push({ code, path, message, ...(nodeType && { nodeType }) });
  };
  const failed = (): ConversionResult => ({ ok: false, problems });
  if (!object(document) || document.type !== 'doc') {
    problem('invalid-document', '', 'Expected the parsed document with type "doc".');
    return failed();
  }

  // Inspect one child at a time: a wide document cannot allocate an unbounded
  // work queue, and a cycle is rejected before the recursive conversion starts.
  const active = new WeakSet<object>();
  const stack: { value: unknown; path: string; depth: number; index: number }[] = [{ value: document, path: '', depth: 0, index: -1 }];
  let count = 0;
  while (stack.length) {
    const frame = stack[stack.length - 1], value = frame.value;
    if (frame.index === -1) {
      count += 1 + (object(value) && Array.isArray(value.marks) ? value.marks.length : 0)
        + (object(value) && object(value.attrs) && Array.isArray(value.attrs.attributes) ? value.attrs.attributes.length : 0);
      if (count > maxNodes || frame.depth > maxDepth) {
        problem('limit-exceeded', frame.path, count > maxNodes ? 'The document exceeds maxNodes.' : 'The document exceeds maxDepth.');
        return failed();
      }
      if (!object(value)) { stack.pop(); continue; }
      if (active.has(value)) { problem('invalid-node', frame.path, 'The document contains a cycle.'); return failed(); }
      active.add(value);
      frame.index = 0;
    }
    const children = object(value) && Array.isArray(value.content) ? value.content : [];
    if (frame.index < children.length) {
      const index = frame.index++;
      stack.push({ value: children[index], path: frame.path + '/content/' + index, depth: frame.depth + 1, index: -1 });
    } else {
      if (object(value)) active.delete(value);
      stack.pop();
    }
  }

  function located(value: unknown, path: string): Located | undefined {
    if (!object(value) || typeof value.type !== 'string') {
      problem('invalid-node', path, 'Expected a node with a string type.');
      return;
    }
    if (value.attrs !== undefined && !object(value.attrs)) problem('invalid-node', path + '/attrs', 'Node attributes must be an object.', value.type);
    if (value.marks !== undefined && !Array.isArray(value.marks)) problem('invalid-node', path + '/marks', 'Node marks must be an array.', value.type);
    return { node: value as unknown as Node, path };
  }
  const childCache = new Map<string, Located[]>();
  function children({ node, path }: Located): Located[] {
    const known = childCache.get(path);
    if (known) return known;
    if (node.content === undefined) return [];
    if (!Array.isArray(node.content)) {
      problem('invalid-node', path + '/content', 'Node content must be an array.', node.type);
      childCache.set(path, []);
      return [];
    }
    const result = node.content.flatMap((value, index) => located(value, path + '/content/' + index) ?? []);
    childCache.set(path, result);
    return result;
  }
  const attrs = ({ node }: Located) => object(node.attrs) ? node.attrs : {};
  function marks(item: Located, run: TextRun, allowed = true): void {
    const list = Array.isArray(item.node.marks) ? item.node.marks : [];
    list.forEach((value, index) => {
      const path = item.path + '/marks/' + index;
      if (!object(value) || typeof value.type !== 'string') { problem('invalid-node', path, 'Expected a mark with a string type.'); return; }
      if (!allowed) { problem('unsupported-mark', path, 'This node cannot retain text formatting or a link.', value.type); return; }
      switch (value.type) {
        case 'bold': run.bold = true; break;
        case 'italic': run.italic = true; break;
        case 'strike': run.strike = true; break;
        case 'code': run.code = true; break;
        case 'link': {
          const href = object(value.attrs) ? value.attrs.href : undefined;
          if (typeof href !== 'string') problem('invalid-node', path + '/attrs/href', 'A link needs a string target.', 'link');
          else run.link = { url: href };
          break;
        }
        default: problem('unsupported-mark', path, 'This text formatting has no portable form.', value.type);
      }
    });
  }
  function text(items: Located[]): Text {
    return items.flatMap(item => {
      if (item.node.type === 'image') { problem('inline-image', item.path, 'Put this image in a paragraph of its own.', 'image'); return []; }
      if (item.node.type !== 'text' && item.node.type !== 'hardBreak') {
        problem('unsupported-node', item.path, 'This inline source has no portable text form.', item.node.type);
        return [];
      }
      if (item.node.type === 'text' && typeof item.node.text !== 'string') {
        problem('invalid-node', item.path + '/text', 'A text node needs a string.', 'text');
        return [];
      }
      if (children(item).length) problem('invalid-node', item.path + '/content', 'Inline text cannot contain nodes.', item.node.type);
      const run: TextRun = { text: item.node.type === 'hardBreak' ? '\n' : item.node.text as string };
      marks(item, run);
      return run.text ? [run] : [];
    });
  }
  function plain(item: Located, singleLine = false): string {
    const parts = children(item).map(child => {
      if (child.node.type !== 'text' || typeof child.node.text !== 'string') {
        problem('invalid-node', child.path, 'Expected literal text in this region.', child.node.type);
        return '';
      }
      marks(child, { text: '' }, false);
      if (children(child).length) problem('invalid-node', child.path + '/content', 'Literal text cannot contain nodes.', 'text');
      return child.node.text;
    });
    const value = parts.join('');
    if (singleLine && /[\r\n]/.test(value)) problem('invalid-node', item.path, 'A title or label must fit on one line.', item.node.type);
    return value;
  }
  function attributes(item: Located, allowed: string[]): Map<string, string | string[]> {
    const result = new Map<string, string | string[]>(), list = attrs(item).attributes;
    const seen = new Set<string>();
    if (list === undefined) return result;
    if (!Array.isArray(list)) { problem('invalid-node', item.path + '/attrs/attributes', 'Component attributes must be an array.', item.node.type); return result; }
    list.forEach((value, index) => {
      const path = item.path + '/attrs/attributes/' + index;
      if (!object(value) || value.type !== 'mdxJsxAttribute' || typeof value.name !== 'string' || !allowed.includes(value.name)) {
        problem('unsupported-attribute', path, 'This component attribute has no portable form.', item.node.type);
        return;
      }
      if (seen.has(value.name)) problem('unsupported-attribute', path, 'Repeated component attributes are ambiguous.', item.node.type);
      seen.add(value.name);
      const raw = value.value;
      if (!(typeof raw === 'string' || raw === null || object(raw) && raw.type === 'mdxJsxAttributeValueExpression' && typeof raw.value === 'string')) {
        problem('invalid-node', path + '/value', 'Invalid component attribute value.', item.node.type);
        return;
      }
      const attribute = value as unknown as Extract<Attribute, { type: 'mdxJsxAttribute' }>;
      const literal = item.node.type === 'Tabs' && value.name === 'items' ? staticList(attribute) : staticText(attribute);
      if (literal === undefined) problem('unsupported-attribute', path, 'This attribute must be a static literal.', item.node.type);
      else result.set(value.name, literal);
    });
    return result;
  }
  function regions(item: Located, hasTitle: boolean): { title: string; body: Located[] } {
    let title: Located | undefined, body: Located | undefined;
    for (const child of children(item)) {
      if (child.node.type === 'mdxInlineRegion' && hasTitle && !title) title = child;
      else if (child.node.type === 'mdxBlockRegion' && !body) body = child;
      else problem('invalid-node', child.path, 'Unexpected or repeated component region.', child.node.type);
    }
    if (hasTitle && !title) problem('invalid-node', item.path + '/content', 'The component is missing its title or label region.', item.node.type);
    if (!body) problem('invalid-node', item.path + '/content', 'The component is missing its body region.', item.node.type);
    return { title: title ? plain(title, true) : '', body: body ? children(body) : [] };
  }
  function image(item: Located): Block | undefined {
    const values = attrs(item), src = values.src, alt = values.alt;
    marks(item, { text: '' }, false);
    if (typeof src !== 'string' || !src.length) { problem('invalid-node', item.path + '/attrs/src', 'An image needs a nonempty string source.', 'image'); return; }
    if (alt !== undefined && alt !== null && typeof alt !== 'string') problem('invalid-node', item.path + '/attrs/alt', 'An image description must be a string.', 'image');
    if (children(item).length) problem('invalid-node', item.path + '/content', 'An image cannot contain nodes.', 'image');
    return { type: 'image', src, alt: typeof alt === 'string' ? alt : '' };
  }
  function table(item: Located): Block {
    const rows = children(item), header = rows[0], columns = header ? children(header) : [];
    if (!columns.length) problem('invalid-node', item.path, 'A table needs a header with at least one column.', 'table');
    const align = columns.map(cell => {
      const value = attrs(cell).align ?? null;
      if (!alignment(value)) { problem('invalid-node', cell.path + '/attrs/align', 'Unknown table alignment.'); return null; }
      return value;
    });
    const converted = rows.map((row, line) => {
      if (row.node.type !== 'tableRow') problem('invalid-node', row.path, 'Expected a table row.', row.node.type);
      const cells = children(row);
      if (cells.length !== columns.length) problem('invalid-node', row.path, 'Every table row must have the header width.', 'tableRow');
      return cells.map((cell, column) => {
        if (cell.node.type !== (line ? 'tableCell' : 'tableHeader')) problem('invalid-node', cell.path, 'Expected a header cell in the first row and a body cell afterward.', cell.node.type);
        const values = attrs(cell);
        if (values.colspan !== undefined && values.colspan !== 1 || values.rowspan !== undefined && values.rowspan !== 1) problem('invalid-node', cell.path + '/attrs', 'Merged table cells have no portable form.');
        if (line && values.align !== undefined && values.align !== null && values.align !== align[column]) problem('invalid-node', cell.path + '/attrs/align', 'Cell alignment must match its column.');
        const parts = children(cell);
        if (parts.length !== 1 || parts[0].node.type !== 'paragraph') {
          problem('invalid-node', cell.path + '/content', 'A table cell must contain one text paragraph.');
          return [];
        }
        return text(children(parts[0]));
      });
    });
    return { type: 'table', align, header: converted[0] ?? [], rows: converted.slice(1) };
  }
  function block(item: Located, leadingMetadata = false): Block | undefined {
    const { node, path } = item, values = attrs(item);
    if (node.type !== 'image') marks(item, { text: '' }, false);
    switch (node.type) {
      case 'paragraph': {
        const parts = children(item);
        if (parts.length === 1 && parts[0].node.type === 'image') return image(parts[0]);
        const runs = text(parts);
        return runs.length ? { type: 'paragraph', text: runs } : undefined;
      }
      case 'heading': {
        const level = values.level;
        if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6) problem('invalid-node', path + '/attrs/level', 'A heading level must be an integer from 1 to 6.', 'heading');
        return { type: 'heading', level: level as 1 | 2 | 3 | 4 | 5 | 6, text: text(children(item)) };
      }
      case 'bulletList': case 'orderedList': case 'taskList': {
        const items = children(item).map(child => {
          if (child.node.type !== (node.type === 'taskList' ? 'taskItem' : 'listItem')) problem('invalid-node', child.path, 'Unexpected list item type.', child.node.type);
          return { child, blocks: within(children(child)) };
        });
        if (node.type === 'taskList') return { type: 'checklist', items: items.map(({ child, blocks }) => {
          const checked = attrs(child).checked;
          if (typeof checked !== 'boolean') problem('invalid-node', child.path + '/attrs/checked', 'A checklist state must be a boolean.', 'taskItem');
          return { checked: checked === true, blocks };
        }) };
        const ordered = node.type === 'orderedList', start = values.start ?? 1;
        if (ordered && (typeof start !== 'number' || !Number.isInteger(start))) problem('invalid-node', path + '/attrs/start', 'An ordered list start must be an integer.', node.type);
        return { type: 'list', ordered, ...(ordered && start !== 1 && { start: start as number }), items: items.map(item => item.blocks) };
      }
      case 'table': return table(item);
      case 'codeBlock': {
        const language = values.language;
        if (language !== undefined && language !== null && typeof language !== 'string') problem('invalid-node', path + '/attrs/language', 'The code language must be a string.', 'codeBlock');
        return { type: 'code', ...(typeof language === 'string' && language && { language }), text: plain(item) };
      }
      case 'blockquote': return { type: 'quote', blocks: within(children(item)) };
      case 'horizontalRule':
        if (children(item).length) problem('invalid-node', path + '/content', 'A divider cannot contain nodes.', node.type);
        return { type: 'divider' };
      case 'image': return image(item);
      case 'drawio': {
        const meta = values.meta;
        if (children(item).length) problem('invalid-node', path + '/content', 'A diagram cannot contain nodes.', node.type);
        if (meta !== undefined && meta !== null && typeof meta !== 'string') { problem('invalid-node', path + '/attrs/meta', 'Diagram settings must be a string.', node.type); return; }
        const src = settingOf(meta as string | null | undefined, 'png'), alt = settingOf(meta as string | null | undefined, 'alt');
        if (!src) { problem('missing-diagram-picture', path + '/attrs/meta', 'Render a PNG and name it with png= before converting this diagram.', node.type); return; }
        return { type: 'diagram', src, ...(alt !== undefined && { alt }) };
      }
      case 'Callout': {
        const properties = attributes(item, ['type', 'title']), { title, body } = regions(item, true);
        const kind = properties.get('type') ?? 'info';
        if (typeof kind !== 'string' || !calloutKinds.has(kind as CalloutKind)) {
          const list = values.attributes;
          const index = Array.isArray(list) ? list.findIndex(value => object(value) && value.name === 'type') : -1;
          problem('invalid-node', path + '/attrs/attributes' + (index < 0 ? '' : '/' + index + '/value'), 'A callout kind must be info, warn, error, or success.', node.type);
        }
        return { type: 'callout', kind: kind as CalloutKind, ...(title && { title }), blocks: within(body) };
      }
      case 'Cards': {
        attributes(item, []);
        return { type: 'cards', cards: children(item).flatMap(card => {
          if (card.node.type !== 'Card') { problem('unsupported-node', card.path, 'Cards can contain only Card components.', card.node.type); return []; }
          const properties = attributes(card, ['title', 'href', 'description']), { title, body } = regions(card, true), href = properties.get('href');
          return [{ title, ...(typeof href === 'string' && { link: { url: href } }), blocks: within(body) }];
        }) };
      }
      case 'Tabs': {
        attributes(item, ['items']);
        return { type: 'tabs', tabs: children(item).flatMap(tab => {
          if (tab.node.type !== 'Tab') { problem('unsupported-node', tab.path, 'Tabs can contain only Tab components.', tab.node.type); return []; }
          attributes(tab, ['value']);
          const { title: label, body } = regions(tab, true);
          return [{ label, blocks: within(body) }];
        }) };
      }
      case 'frontmatter': if (leadingMetadata) return;
    }
    problem('unsupported-node', path, 'This source node has no portable block form.', node.type);
    return undefined;
  }
  function within(items: Located[], documentBody = false): Block[] {
    return items.flatMap((item, index) => block(item, documentBody && index === 0) ?? []);
  }
  const root = located(document, '')!;
  marks(root, { text: '' }, false);
  const blocks = within(children(root), true);
  return problems.length ? failed() : { ok: true, blocks };
}
