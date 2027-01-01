import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import remarkFrontmatter from 'remark-frontmatter';
import { parse as parseJs, parseExpression } from '@babel/parser';
import type { DiskFile, MovePlan } from '../types';
import { createRoutes } from './routes';

type Ast = { type?: string; start?: number; end?: number; [key: string]: any };
type Ref = { value: string; start: number; end: number; quoted: boolean; module?: boolean; angle?: boolean };
type Edit = { start: number; end: number; value: string };
const processor = unified().use(remarkParse).use(remarkMdx).use(remarkFrontmatter, ['yaml']);
export const parent = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const movedPath = (path: string, from: string, to: string) => path === from || path.startsWith(from + '/') ? to + path.slice(from.length) : path;
export function normalize(path: string) {
  const result: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!result.length) return null; result.pop(); }
    else result.push(part);
  }
  return result.join('/');
}
function relative(from: string, to: string) {
  const a = from.split('/').filter(Boolean), b = to.split('/').filter(Boolean);
  while (a.length && b.length && a[0] === b[0]) { a.shift(); b.shift(); }
  return [...a.map(() => '..'), ...b].join('/') || '.';
}
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const encodeBarePath = (path: string) => encodePath(path).replace(/[()]/g, char => char === '(' ? '%28' : '%29');
const external = (url: string) => /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\?)/i.test(url);
const unescapeMarkdown = (value: string) => value.replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** Locate the destination span inside a raw Markdown link, image, or definition token. */
function findDestination(raw: string, type: string, url: string): { start: number; end: number; angle: boolean } | null {
  let index = type === 'image' ? 2 : 1;
  if (type === 'image' && (raw[0] !== '!' || raw[1] !== '[')) return null;
  if (type !== 'image' && raw[0] !== '[') return null;
  // Skip the label, respecting nested brackets, backslash escapes, and inline code spans.
  let depth = 1;
  while (index < raw.length && depth > 0) {
    const char = raw[index];
    if (char === '\\' && index + 1 < raw.length) {
      index += 2;
      continue;
    }
    if (char === '`') {
      let ticks = 0;
      while (raw[index + ticks] === '`') ticks++;
      const close = raw.indexOf('`'.repeat(ticks), index + ticks);
      if (close >= 0) {
        let end = close + ticks;
        while (raw[end] === '`') end++;
        if (end - close === ticks) {
          index = end;
          continue;
        }
      }
      index += ticks;
      continue;
    }
    if (char === '[') depth++;
    else if (char === ']') depth--;
    index++;
  }
  if (depth !== 0) return null;
  const opener = type === 'definition' ? ':' : '(';
  if (raw[index] !== opener) return null;
  index++;
  while (index < raw.length && /[ \t\r\n]/.test(raw[index])) index++;
  if (index >= raw.length) return null;

  let start = index;
  let end = index;
  let angle = false;
  if (raw[index] === '<') {
    angle = true;
    start = index + 1;
    index = start;
    while (index < raw.length) {
      const char = raw[index];
      if (char === '\\' && index + 1 < raw.length) {
        index += 2;
        continue;
      }
      if (char === '\n' || char === '\r') return null;
      if (char === '>') break;
      index++;
    }
    if (index >= raw.length || raw[index] !== '>') return null;
    end = index;
  } else {
    let parenDepth = 0;
    while (index < raw.length) {
      const char = raw[index];
      if (char === '\\' && index + 1 < raw.length) {
        index += 2;
        continue;
      }
      if (/[ \t\r\n]/.test(char)) break;
      if (char === '(') parenDepth++;
      else if (char === ')') {
        if (parenDepth === 0) break;
        parenDepth--;
      }
      index++;
    }
    end = index;
  }
  const token = raw.slice(start, end);
  const unescaped = unescapeMarkdown(token);
  if (unescaped !== url && token !== url) {
    try {
      if (decodeURI(unescaped) !== url && encodeURI(url) !== unescaped) return null;
    } catch {
      return null;
    }
  }
  return { start, end, angle };
}

function visit(node: Ast, callback: (node: Ast) => void) {
  if (!node || typeof node !== 'object') return;
  callback(node);
  for (const [key, value] of Object.entries(node)) {
    if (['position', 'data', 'loc', 'comments', 'tokens'].includes(key)) continue;
    if (Array.isArray(value)) value.forEach(v => { if (v && typeof v === 'object') visit(v, callback); });
    else if (value && typeof value === 'object') visit(value as Ast, callback);
  }
}
function moduleRefs(source: string, offset: number, refs: Ref[], warnings: string[], label: string) {
  const tree = parseJs(source, { sourceType: 'module', plugins: ['typescript', 'jsx'], createImportExpressions: true });
  const add = (node: Ast | undefined) => {
    if (node?.type === 'StringLiteral') refs.push({ value: node.value, start: offset + node.start!, end: offset + node.end!, quoted: true, module: true });
  };
  visit(tree as unknown as Ast, node => {
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type || '')) add(node.source);
    if (node.type === 'ImportExpression') {
      if (node.source?.type === 'StringLiteral') add(node.source);
      else warnings.push(label + ': dynamic import needs manual review.');
    }
  });
}
function markdownRefs(file: DiskFile, warnings: string[]): Ref[] {
  const refs: Ref[] = [];
  const tree = processor.parse(file.content) as unknown as Ast;
  visit(tree, node => {
    const start = node.position?.start?.offset, end = node.position?.end?.offset;
    if (typeof start !== 'number' || typeof end !== 'number') return;
    const raw = file.content.slice(start, end);
    if (['link', 'image', 'definition'].includes(node.type || '') && node.url && !external(node.url)) {
      const found = findDestination(raw, node.type!, node.url);
      if (found) refs.push({ value: node.url, start: start + found.start, end: start + found.end, quoted: false, angle: found.angle });
    }
    if (node.type === 'mdxjsEsm') moduleRefs(raw, start, refs, warnings, file.path);
    if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
      for (const attr of node.attributes || []) {
        if (attr.type !== 'mdxJsxAttribute' || !['src', 'href', 'poster'].includes(attr.name)) continue;
        const a = attr.position?.start?.offset, z = attr.position?.end?.offset;
        if (typeof a !== 'number' || typeof z !== 'number') {
          warnings.push(file.path + ': review the ' + attr.name + ' attribute on ' + (node.name || 'JSX') + '.'); continue;
        }
        const attrSource = file.content.slice(a, z);
        const equals = attrSource.indexOf('=');
        const value = attrSource.slice(equals + 1).trim();
        const valueAt = a + attrSource.indexOf(value, equals + 1);
        if (typeof attr.value === 'string') {
          refs.push({ value: attr.value, start: valueAt, end: valueAt + value.length, quoted: true });
        } else if (value.startsWith('{') && value.endsWith('}')) {
          try {
            const expression = parseExpression(value.slice(1, -1)) as unknown as Ast;
            if (expression.type === 'StringLiteral') refs.push({ value: expression.value, start: valueAt + 1 + expression.start!, end: valueAt + 1 + expression.end!, quoted: true });
            else warnings.push(file.path + ': dynamic ' + attr.name + ' needs manual review.');
          } catch { warnings.push(file.path + ': dynamic ' + attr.name + ' needs manual review.'); }
        }
      }
    }
  });
  return refs;
}

function resolve(value: string, doc: string, paths: Set<string>, module = false) {
  if (external(value) || (module && !value.startsWith('.') && !value.startsWith('/'))) return null;
  const suffixAt = value.search(/[?#]/);
  const url = suffixAt < 0 ? value : value.slice(0, suffixAt), suffix = suffixAt < 0 ? '' : value.slice(suffixAt);
  let decoded: string;
  try { decoded = decodeURIComponent(url); } catch { return null; }
  const target = normalize((decoded.startsWith('/') ? '' : parent(doc) + '/') + decoded);
  if (target === null) return null;
  const candidates = [target, target + '.mdx', target + '.md', target + '.tsx', target + '.ts', target + '.jsx', target + '.js', target + '/index.mdx', target + '/index.md', target + '/index.tsx', target + '/index.ts'];
  const found = candidates.find(path => paths.has(path));
  return found ? { target: found, suffix, url, exact: found === target, index: found.startsWith(target + '/index.') } : null;
}
function replacement(ref: Ref, doc: string, paths: Set<string>, from: string, to: string, warnings: string[], route: ReturnType<typeof createRoutes>) {
  if(ref.module&&/^(?:@\/|~\/)/.test(ref.value)){warnings.push(doc+': project alias '+ref.value+' needs manual review.');return null;}
  const write = (value: string) => ref.quoted ? JSON.stringify(value) : value;
  if (!ref.module && ref.value.startsWith('/')) {
    const next = route(ref.value, doc);
    if (next !== undefined) return next === null ? null : write(next);
    // Next.js serves public/images/a.png as /images/a.png.
    const asset = resolve('/public' + ref.value, doc, paths);
    if (asset?.exact && !paths.has(asset.target.slice('public/'.length))) {
      const target = movedPath(asset.target, from, to);
      if (target === asset.target) return null;
      if (target.startsWith('public/')) return write('/' + encodePath(target.slice('public/'.length)) + asset.suffix);
      warnings.push(doc + ': ' + ref.value + ' points to a file that leaves the public folder. Review it.');
      return null;
    }
  }
  const found = resolve(ref.value, doc, paths, ref.module);
  const nextDoc = movedPath(doc, from, to);
  if (!found) {
    // A link from the site root does not depend on where this page lives.
    if (nextDoc !== doc && !external(ref.value) && !ref.value.startsWith('/') && (!ref.module || ref.value.startsWith('.'))) warnings.push(doc + ': could not resolve ' + ref.value + '.');
    return null;
  }
  const target = movedPath(found.target, from, to);
  if (nextDoc === doc && target === found.target) return null;
  let outputTarget = target;
  if (!found.exact) outputTarget = found.index ? parent(target) : target.replace(/\.(mdx?|[jt]sx?)$/i, '');
  let output = found.url.startsWith('/') ? '/' + outputTarget : relative(parent(nextDoc), outputTarget);
  if (!output.startsWith('.') && !output.startsWith('/') && (ref.module || found.url.startsWith('./'))) output = './' + output;
  if (!ref.module) output = ref.angle ? encodePath(output) : encodeBarePath(output);
  output += found.suffix;
  return write(output);
}

function pageArray(file: DiskFile) {
  const node = parseExpression(file.content) as unknown as Ast;
  const property = node.properties?.find((p: Ast) => (p.key?.name || p.key?.value) === 'pages');
  if (property?.value?.type !== 'ArrayExpression') return null;
  const array = property.value;
  if (!array.elements.every((e: Ast) => e?.type === 'StringLiteral')) return null;
  return { start: array.start!, end: array.end!, values: array.elements.map((e: Ast) => String(e.value)) as string[] };
}
export function planMove(files: DiskFile[], from: string, to: string, directories: string[] = []): MovePlan {
  const warnings: string[] = [], patches: MovePlan['patches'] = [];
  const paths = new Set([...files.map(f => f.path), ...directories]);
  // The target may be a binary asset not included in the text files.
  paths.add(from);
  const route = createRoutes(paths, path => movedPath(path, from, to), warnings);
  const metaArrays = new Map<string, { file: DiskFile; array: NonNullable<ReturnType<typeof pageArray>>; next: string[] }>();
  for (const file of files) {
    if (basename(file.path) !== 'meta.json') continue;
    try { const array = pageArray(file); if (array) metaArrays.set(file.path, { file, array, next: [...array.values] }); }
    catch { warnings.push(file.path + ': invalid metadata needs manual review.'); }
  }
  for (const metadata of metaArrays.values()) {
    const nextDoc = movedPath(metadata.file.path, from, to);
    metadata.next = metadata.array.values.flatMap(value => {
      const link = value.match(/^((?:external:)?(?:\[[^\]]*\])+\()(\/[^)]*)(\))$/);
      if (link) { const next = route(link[2], metadata.file.path); return [next ? link[1] + next + link[3] : value]; }
      if (value === '...' || value.startsWith('---') || value.includes('://') || value.includes('[')) return [value];
      const prefix = value.startsWith('...') ? '...' : value.startsWith('!') ? '!' : '';
      const raw = value.slice(prefix.length);
      const found = resolve(raw, metadata.file.path, paths);
      if (!found) return [value];
      const target = movedPath(found.target, from, to);
      if (target === found.target && nextDoc === metadata.file.path) return [value];
      let output = relative(parent(nextDoc), found.exact ? target : found.index ? parent(target) : target.replace(/\.mdx?$/i, ''));
      if (output.startsWith('../')) return [];
      if (output.startsWith('./')) output = output.slice(2);
      return [prefix + output];
    });
  }
  // Keep the new parent's explicit navigation list consistent, without reordering siblings.
  const oldParent = parent(from), newParent = parent(to);
  if (oldParent !== newParent) {
    const destinationMeta = metaArrays.get((newParent ? newParent + '/' : '') + 'meta.json');
    const oldMeta = metaArrays.get((oldParent ? oldParent + '/' : '') + 'meta.json');
    const oldSlug = basename(from).replace(/\.mdx?$/i, '');
    const newSlug = basename(to).replace(/\.mdx?$/i, '');
    if (destinationMeta && oldMeta?.array.values.includes(oldSlug) && !destinationMeta.next.includes(newSlug)) destinationMeta.next.push(newSlug);
  }
  for (const file of files) {
    const edits: Edit[] = [];
    try {
      const metadata = metaArrays.get(file.path);
      if (metadata) {
        if (JSON.stringify(metadata.array.values) !== JSON.stringify(metadata.next)) {
          const multiline = file.content.slice(metadata.array.start, metadata.array.end).includes('\n');
          const indent = file.content.slice(0, metadata.array.start).split('\n').pop()?.match(/^\s*/)?.[0] || '';
          const value = multiline ? '[\n' + metadata.next.map(v => indent + '  ' + JSON.stringify(v)).join(',\n') + '\n' + indent + ']' : JSON.stringify(metadata.next);
          edits.push({ start: metadata.array.start, end: metadata.array.end, value });
        }
      } else if (/\.(md|mdx)$/i.test(file.path)) {
        for (const ref of markdownRefs(file, warnings)) {
          const value = replacement(ref, file.path, paths, from, to, warnings, route);
          if (value !== null) edits.push({ start: ref.start, end: ref.end, value });
        }
      } else if (/\.[jt]sx?$|\.mjs$/i.test(file.path)) {
        const refs: Ref[] = [];
        moduleRefs(file.content, 0, refs, warnings, file.path);
        for (const ref of refs) {
          const value = replacement(ref, file.path, paths, from, to, warnings, route);
          if (value !== null) edits.push({ start: ref.start, end: ref.end, value });
        }
      }
    } catch { warnings.push(file.path + ': syntax prevented reference analysis; review this file.'); }
    let content = file.content;
    const unique = [...new Map(edits.map(e => [e.start + ':' + e.end, e])).values()].sort((a,b) => b.start - a.start);
    for (const edit of unique) content = content.slice(0, edit.start) + edit.value + content.slice(edit.end);
    if (content !== file.content) patches.push({ path: file.path, expected: file.content, content });
  }
  return { patches, warnings: [...new Set(warnings)] };
}
