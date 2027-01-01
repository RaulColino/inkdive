import type { JSONContent } from '@tiptap/core';
import { findAttribute, listExpression, staticList, staticText, withAttribute } from './attributes';
import type { Attribute } from './attributes';
import { hasLine } from './components';
import { sourceBlocks } from './extensions';
import { keyOf, parseDoc, parseWith } from './parse';
import type { Language, Snapshot } from './parse';
import { writer } from './style';
import type { Tree } from './style';

type Mark = NonNullable<JSONContent['marks']>[number];
interface Leaf { node: JSONContent; marks: Mark[] }
const markOrder = ['link', 'bold', 'italic', 'strike'];
const wrappers: Record<string, string> = { bold: 'strong', italic: 'emphasis', strike: 'delete' };
const sameMark = (a: Mark, b: Mark) => a.type === b.type && JSON.stringify(a.attrs) === JSON.stringify(b.attrs);
const plainText = (node: JSONContent): string => node.text ?? (node.content || []).map(plainText).join('');

function leafTree({ node, marks }: Leaf): Tree {
  if (node.type === 'text') return { type: marks.some(mark => mark.type === 'code') ? 'inlineCode' : 'text', value: node.text };
  if (node.type === 'hardBreak') return { type: 'break' };
  if (node.type === 'image') return { type: 'image', url: node.attrs!.src || '', alt: node.attrs!.alt || '', title: node.attrs!.title };
  return { type: 'raw', kind: 'inline', value: node.attrs!.value };
}
const isSpace = (node?: Tree) => node?.type === 'break' || node?.type === 'text' && !node.value.trim();
function push(list: Tree[], node: Tree) {
  const last = list.at(-1);
  if (node.type === 'text' && last?.type === 'text') last.value += node.value;
  else if (node.type !== 'text' || node.value) list.push(node);
}
/** Turn flat, marked text into nested Markdown. The mark that runs longest goes outside. */
function nest(leaves: Leaf[]): Tree[] {
  const result: Tree[] = [];
  for (let start = 0; start < leaves.length;) {
    let end = start + 1, outer: Mark | undefined;
    for (const type of markOrder) {
      const mark = leaves[start].marks.find(item => item.type === type);
      if (!mark) continue;
      let stop = start + 1;
      while (stop < leaves.length && leaves[stop].marks.some(item => sameMark(item, mark))) stop++;
      if (!outer || stop > end) { outer = mark; end = stop; }
    }
    if (!outer) { push(result, leafTree(leaves[start])); start = end; continue; }
    const mark = outer, children = nest(leaves.slice(start, end).map(leaf => ({ node: leaf.node, marks: leaf.marks.filter(item => !sameMark(item, mark)) })));
    if (mark.type === 'link') {
      push(result, { type: 'link', url: mark.attrs!.href || '', title: mark.attrs!.title, bare: mark.attrs!.bare, children });
    } else {
      // Markdown emphasis cannot start or end with a space, so move spaces outside.
      const before: Tree[] = [], after: Tree[] = [];
      while (isSpace(children[0])) before.push(children.shift()!);
      while (isSpace(children.at(-1))) after.unshift(children.pop()!);
      const first = children[0], last = children.at(-1);
      if (first?.type === 'text') { const space = first.value.match(/^\s*/)![0]; first.value = first.value.slice(space.length); before.push({ type: 'text', value: space }); }
      if (last?.type === 'text') { const space = last.value.match(/\s*$/)![0]; last.value = last.value.slice(0, last.value.length - space.length); after.unshift({ type: 'text', value: space }); }
      before.forEach(node => push(result, node));
      if (children.length) push(result, { type: wrappers[mark.type], children });
      after.forEach(node => push(result, node));
    }
    start = end;
  }
  return result;
}
/** Write a bare URL as it was, when the text around it lets it end in the same place. */
function bareLinks(nodes: Tree[]): Tree[] {
  return nodes.map((node, index) => {
    if (node.type !== 'link') return node.children ? { ...node, children: bareLinks(node.children) } : node;
    const [only] = node.children!, text = node.children!.length === 1 && only.type === 'text' ? only.value : '';
    const before = nodes[index - 1], next = nodes[index + 1];
    const standsAlone = (!before || before.type === 'text' && /[\s(]$/.test(before.value)) && (!next || next.type === 'text' && /^(?:\s|\)?[.,:;!?]?(?:\s|$))/.test(next.value));
    const matches = [text, 'http://' + text, 'mailto:' + text].includes(node.url);
    return matches && (node.bare || /^https?:/.test(text)) && !node.title && standsAlone && !/[\s<>]/.test(text) ? { type: 'raw', kind: 'inline', value: text } : node;
  });
}
function phrasing(content: JSONContent[] = []): Tree[] {
  const nodes = nest(content.map(node => ({ node, marks: node.marks || [] })));
  const trim = (side: 'start' | 'end') => {
    for (;;) {
      const node = side === 'start' ? nodes[0] : nodes.at(-1);
      if (node?.type === 'text') node.value = side === 'start' ? node.value.replace(/^[ \t\n]+/, '') : node.value.replace(/[ \t\n]+$/, '');
      if (!node || !(node.type === 'break' || node.type === 'text' && !node.value)) return;
      if (side === 'start') nodes.shift(); else nodes.pop();
    }
  };
  trim('start'); trim('end');
  return bareLinks(nodes);
}
const isEmpty = (node: JSONContent) => node.type === 'paragraph' && !phrasing(node.content).length;

type Writing = Language & { snapshot: Snapshot };
function componentTree(node: JSONContent, writing: Writing): Tree {
  const { specs } = writing, spec = specs.get(node.type!)!;
  let attributes: Attribute[] = node.attrs!.attributes || [];
  const element = (type: string, children: Tree[], extra = {}): Tree => ({ type, name: spec.name, attributes, children, ...extra });
  if (spec.child) {
    let children = node.content || [];
    const names = children.map(child => plainText(child.content![0])), list = spec.labels && findAttribute(attributes, spec.labels);
    if (list) {
      const previous = staticList(list) || [];
      if (JSON.stringify(previous) !== JSON.stringify(names)) attributes = withAttribute(attributes, spec.labels!, listExpression(names));
      // A tab's `value` has to match its label, so rename both.
      children = children.map((child, index) => {
        const own = child.attrs!.attributes || [], value = staticText(findAttribute(own, 'value'));
        return value === undefined || value === names[index] || !previous.includes(value) ? child : { ...child, attrs: { ...child.attrs, attributes: withAttribute(own, 'value', names[index]) } };
      });
    } else if (spec.labels) {
      children = children.map((child, index) => {
        const own = child.attrs!.attributes || [], value = findAttribute(own, 'value');
        return (staticText(value) ?? '') === names[index] ? child : { ...child, attrs: { ...child.attrs, attributes: withAttribute(own, 'value', names[index] || undefined) } };
      });
    }
    return element('mdxJsxFlowElement', children.map(child => componentTree(child, writing)), { tight: node.attrs!.tight });
  }
  const line = hasLine(specs, spec), title = line ? node.content![0] : undefined, region = node.content![line ? 1 : 0], body = (region.content || []).filter(child => !isEmpty(child));
  if (spec.title) {
    const text = plainText(title!), attribute = findAttribute(attributes, spec.title);
    if ((staticText(attribute) ?? '') !== text) attributes = withAttribute(attributes, spec.title, text || undefined);
  }
  const single = body.length === 1 && body[0].type === 'paragraph' ? body[0].content! : undefined;
  if (spec.bodyAttribute && node.attrs!.form === 'attribute') {
    const simple = !body.length || single?.every(child => child.type === 'text' && !child.marks?.length);
    attributes = withAttribute(attributes, spec.bodyAttribute, simple && single ? plainText(body[0]) : undefined);
    if (simple) return element('mdxJsxFlowElement', []);
  }
  if (node.attrs!.form === 'inline' && single) return { type: 'paragraph', children: [element('mdxJsxTextElement', phrasing(single))] };
  return element('mdxJsxFlowElement', body.map(child => blockTree(child, writing)));
}
function tableTree(node: JSONContent): Tree {
  const rows = node.content || [], width = Math.max(...rows.map(row => row.content?.length || 0));
  const cell = (item?: JSONContent): Tree => {
    const children: Tree[] = [];
    // A Markdown cell is one line. Separate several paragraphs with <br />.
    for (const part of (item?.content || []).filter(child => !isEmpty(child))) {
      if (children.length) children.push({ type: 'raw', kind: 'inline', value: '<br />' });
      children.push(...part.type === 'paragraph' ? phrasing(part.content) : [{ type: 'text', value: plainText(part).replace(/\s+/g, ' ') }]);
    }
    return { type: 'tableCell', children };
  };
  return {
    type: 'table', align: Array.from({ length: width }, (_, column) => rows[0]?.content?.[column]?.attrs?.align ?? null),
    children: rows.map(row => ({ type: 'tableRow', children: Array.from({ length: width }, (_, column) => cell(row.content?.[column])) })),
  };
}
function blockTree(node: JSONContent, writing: Writing, reuse = true): Tree {
  const inner = (content: JSONContent[] = []) => content.filter(child => !isEmpty(child)).map(child => blockTree(child, writing));
  const type = node.type!, original = reuse ? writing.snapshot.nested.get(keyOf(node)) : undefined;
  if (original !== undefined) return { type: 'raw', kind: type.endsWith('List') ? 'list' : type, value: original };
  if (sourceBlocks.includes(type)) return { type: 'raw', kind: type, value: node.attrs!.value };
  if (writing.specs.has(type)) return componentTree(node, writing);
  switch (type) {
    case 'paragraph': return { type, children: phrasing(node.content) };
    case 'heading': return { type, depth: node.attrs!.level, children: phrasing(node.content) };
    case 'horizontalRule': return { type: 'thematicBreak' };
    case 'blockquote': return { type, children: inner(node.content) };
    // Without a language, the text after it would become the language.
    case 'codeBlock': return { type: 'code', lang: node.attrs!.language || (node.attrs!.meta ? 'text' : null), meta: node.attrs!.meta, value: plainText(node) };
    case 'drawio': return { type: 'code', lang: 'drawio', meta: node.attrs!.meta, value: node.attrs!.value };
    case 'table': return tableTree(node);
    case 'bulletList': case 'orderedList': case 'taskList': return {
      type: 'list', ordered: type === 'orderedList', start: node.attrs!.start ?? 1, spread: !!node.attrs!.spread,
      children: (node.content || []).map(item => {
        const [first, ...rest] = item.content || [];
        // The checkbox is only written in front of a real paragraph.
        const children = [...first && !isEmpty(first) ? [blockTree(first, writing, item.type !== 'taskItem')] : [], ...inner(rest)];
        return { type: 'listItem', spread: !!item.attrs!.spread, checked: item.type === 'taskItem' ? !!item.attrs!.checked : null, children };
      }),
    };
  }
  throw new Error('Inkdive cannot write a block of type ' + type + '.');
}

/** Drop the escapes that a cautious writer adds but this text does not need, such as snake\_case. */
function withoutNeedlessEscapes(text: string, language: Language, definitions: boolean): string {
  const meaning = (source: string) => { try { return JSON.stringify(parseDoc(language, source)); } catch { return null; } };
  const pattern = definitions ? /\\([!-/:-@\]-`{-~])/g : /\\([!-/:-@[-`{-~])/g;
  const escapes = [...text.matchAll(pattern)].map(match => match.index);
  if (!escapes.length || escapes.length > 200) return text;
  const wanted = meaning(text), bare = text.replace(pattern, '$1');
  if (wanted === null) return text;
  if (meaning(bare) === wanted) return bare;
  if (escapes.length > 40) return text;
  // From the end, so that earlier positions stay valid.
  for (const at of escapes.reverse()) {
    const next = text.slice(0, at) + text.slice(at + 1);
    if (meaning(next) === wanted) text = next;
  }
  return text;
}
/** Put line breaks back where the original paragraph had them, on both sides of the edit. */
function rewrap(text: string, original: string): string {
  if (!original.includes('\n') || text.includes('\n')) return text;
  const words = text.split(' '), before = original.split(/\s+/), breaks = new Set<number>();
  let index = 0;
  for (const line of original.split('\n').slice(0, -1)) breaks.add(index += line.trim().split(/\s+/).length);
  let head = 0, tail = 0;
  while (head < Math.min(words.length, before.length) && words[head] === before[head]) head++;
  while (tail < Math.min(words.length, before.length) - head && words.at(-1 - tail) === before.at(-1 - tail)) tail++;
  const shift = words.length - before.length;
  return words.map((word, at) => (at ? at <= head && breaks.has(at) || at >= words.length - tail && breaks.has(at - shift) ? '\n' : ' ' : '') + word).join('');
}
const listKind = (type?: string) => type === 'taskList' ? 'bulletList' : type;

export function serializeWith(language: Language, doc: JSONContent, snapshot?: Snapshot): string {
  const nodes = (doc.content || []).filter(node => !isEmpty(node)), keys = nodes.map(keyOf);
  const base = snapshot || parseWith(language, '').snapshot, { blocks, gaps } = base;
  if (keys.length === blocks.length && keys.every((key, index) => key === blocks[index].key)) return base.source;

  // Match blocks with their originals: first from both ends, then by content, so moved blocks keep their source.
  const slots: number[] = keys.map(() => -1), kept: boolean[] = keys.map(() => false);
  let head = 0, tail = 0;
  while (head < Math.min(keys.length, blocks.length) && keys[head] === blocks[head].key) { slots[head] = head; kept[head++] = true; }
  while (tail < Math.min(keys.length, blocks.length) - head && keys.at(-1 - tail) === blocks.at(-1 - tail)!.key) { const at = keys.length - 1 - tail; slots[at] = blocks.length - 1 - tail++; kept[at] = true; }
  const free = new Map<string, number[]>();
  for (let index = head; index < blocks.length - tail; index++) free.set(blocks[index].key, [...free.get(blocks[index].key) || [], index]);
  for (let index = head; index < keys.length - tail; index++) {
    const match = free.get(keys[index])?.shift();
    if (match !== undefined) { slots[index] = match; kept[index] = true; }
  }
  // With the same number of blocks, an unmatched one was edited in place.
  if (keys.length === blocks.length) slots.forEach((slot, index) => { if (slot < 0 && !kept.some((yes, at) => yes && slots[at] === index)) slots[index] = index; });

  let output = '', previous = '';
  nodes.forEach((node, index) => {
    const slot = slots[index], before = slots[index - 1];
    let text: string;
    // Two lists that were not neighbours before would merge, so the second is rewritten with another marker.
    const joinsList = index > 0 && !!node.type?.endsWith('List') && listKind(node.type) === listKind(nodes[index - 1].type);
    if (kept[index] && !(joinsList && slot !== before + 1)) text = blocks[slot].source;
    else {
      const style = { ...base.style };
      // At the top of a file, --- would open frontmatter.
      if (!index && style.rule === '-') style.rule = '*';
      const last = previous.trimStart()[0];
      if (joinsList) {
        if (node.type === 'orderedList') style.ordered = /^\s*\d+\./.test(previous) ? ')' : '.';
        else if (last === style.bullet) style.bullet = last === '-' ? '*' : '-';
      }
      const cache = JSON.stringify(style) + keys[index], known = base.written.get(cache);
      const rawOnly = node.type === 'codeBlock' || node.type === 'drawio' || sourceBlocks.includes(node.type!);
      text = known ?? (() => {
        const written = writer(style)({ type: 'root', children: [blockTree(node, { ...language, snapshot: base })] });
        return rawOnly ? written : withoutNeedlessEscapes(written, language, base.definitions);
      })();
      if (known === undefined) { if (base.written.size > 300) base.written.clear(); base.written.set(cache, text); }
      if (node.type === 'paragraph' && blocks[slot]?.type === 'paragraph') text = rewrap(text, blocks[slot].source);
    }
    // Keep the original spacing between neighbours, unless a changed kind of block could then run into the next.
    const sameKind = (at: number) => kept[at] || nodes[at].type === blocks[slots[at]]?.type;
    const gap = before >= 0 && slot === before + 1 && sameKind(index) && sameKind(index - 1) ? gaps[before] : '\n\n';
    output += (index ? gap : base.leading) + text;
    previous = text;
  });
  if (nodes.length) output += blocks.length ? base.trailing : '\n';
  return base.mark + (base.crlf ? output.replace(/\n/g, '\r\n') : output);
}
