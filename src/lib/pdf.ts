import type { JSONContent } from '@tiptap/core';
import type { ContentText, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { defaultEngine, diagramWidth, drawPreview } from 'inkdive/app';
import { arrow, calloutIcon, checkbox, flow, grid, ink, PAGE_MARGIN, PAGE_WIDTH, panel, printable, px, quote, space, type } from './pdf-style';
import type { Block, Box, Font } from './pdf-style';

/** Room for a picture on a page of its own, with its caption. */
const PICTURE_HEIGHT = 650;
/** Longer code may continue on the next page. */
const LONG_CODE = 30;
interface Options {
  title: string;
  source: string;
  loadImage: (src: string) => Promise<string>;
  drawio: string;
}

export const pdfFilename = (path: string) => (path.split('/').pop() || 'document').replace(/\.[^.]+$/, '') + '.pdf';

/** Load images through the same local-file resolver as the editor. Canvas also converts SVG, GIF and WebP to PNG. */
async function imageData(src: string): Promise<{ data: string; width: number }> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('An image took too long to load.')), 15_000);
    image.onload = () => {
      clearTimeout(timer);
      try {
        // Drawings stay sharp at any size, so they get more pixels than they ask for.
        const scale = Math.min(/^data:image\/svg|\.svg(?:[?#]|$)/i.test(src) ? 3 : 1, 2000 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Images could not be prepared for the PDF.');
        // The editor rounds the corners by 10px, at the size at which it shows the image.
        const { width, height } = canvas, radius = Math.min(10 * width / Math.min(image.naturalWidth || width, PAGE_WIDTH / px(1)), width / 2, height / 2);
        context.moveTo(radius, 0);
        context.arcTo(width, 0, width, height, radius);
        context.arcTo(width, height, 0, height, radius);
        context.arcTo(0, height, 0, 0, radius);
        context.arcTo(0, 0, width, 0, radius);
        context.clip();
        context.drawImage(image, 0, 0, width, height);
        resolve({ data: canvas.toDataURL('image/png'), width: image.naturalWidth || width });
      } catch (error) { reject(error); }
    };
    image.onerror = () => { clearTimeout(timer); reject(new Error('An image could not be loaded.')); };
    image.src = src;
  });
}

/** Where a block stands: the width in points, and the text size and paragraph margin in CSS pixels. */
interface Place { width: number; size: number; gap: number }
const headings: { size: number; font: Font; top: number; bottom: number }[] = [
  { size: 32, font: 'Serif', top: 20, bottom: 24 }, { size: 25, font: 'Serif', top: 36, bottom: 15 },
  { size: 18, font: 'Medium', top: 26, bottom: 12 }, ...Array(3).fill({ size: 16, font: 'Medium', top: 26, bottom: 12 }),
];
const sourceLabels: Record<string, string> = { mdxFlowExpression: 'MDX expression', mdxJsxFlowElement: 'Custom component', verbatim: 'Preserved source' };
const attribute = (node: JSONContent, name: string) => String((node.attrs?.attributes || []).find((item: { type: string; name: string }) => item.type === 'mdxJsxAttribute' && item.name === name)?.value || '');
const plainText = (node?: JSONContent): string => node?.text ?? (node?.content || []).map(plainText).join('');

/**
 * Build from the latest source, so source mode and unsaved edits export the same document.
 * The sizes, margins and colors are those of the editor's stylesheet.
 */
export async function pdfDefinition({ title, source, loadImage, drawio }: Options): Promise<TDocumentDefinitions> {
  const { doc } = defaultEngine.parse(source);
  /** Flat runs that each carry all of their formatting: pdfmake ignores the formatting of text that contains other text. */
  const inline = (node: JSONContent, size: number, font: Font): ContentText[] => {
    if (node.type === 'hardBreak') return [{ text: '\n' }];
    const marks = new Map((node.marks || []).map(mark => [mark.type, mark])), code = marks.has('code') || node.type === 'inlineSource', link = marks.get('link');
    const text = node.type === 'inlineSource' ? String(node.attrs?.value ?? '') : node.text;
    if (text === undefined) return (node.content || []).flatMap(child => inline(child, size, font));
    const style: Omit<ContentText, 'text'> = {};
    if (link) {
      Object.assign(style, { color: ink.link, decoration: 'underline', decorationColor: ink.link });
      if (/^(https?:|mailto:|tel:)/i.test(link.attrs?.href || '')) style.link = link.attrs!.href;
    }
    if (marks.has('bold')) { style.bold = true; style.color = ink.strong; }
    if (marks.has('italic')) style.italics = true;
    if (marks.has('strike')) style.decoration = link ? ['underline', 'lineThrough'] : 'lineThrough';
    if (code) Object.assign(style, { font: 'Mono', background: ink['code-bg'], color: ink.code, fontSize: px(size * .85), characterSpacing: 0 });
    return printable(text, code ? 'Mono' : font).map(run => ({ ...style, ...run }));
  };
  const blocks = async (nodes: JSONContent[] | undefined, place: Place): Promise<Box[]> => (await Promise.all((nodes || []).map(child => block(child, place)))).flat();
  const picture = async (node: JSONContent, width: number): Promise<Box> => {
    const src = String(node.attrs?.src || '');
    try {
      const image = await imageData(/^(https?:|data:)/i.test(src) ? src : await loadImage(src));
      const caption: Block[] = node.attrs?.alt ? [{ text: printable(String(node.attrs.alt), 'Text'), ...type(11), color: ink.muted, alignment: 'center', margin: space(0, 8, 0, 0) }] : [];
      return { node: { stack: [{ image: image.data, width: Math.min(width, px(image.width)), maxHeight: PICTURE_HEIGHT }, ...caption], unbreakable: true }, top: 24, bottom: 24 };
    } catch { throw new Error('Could not export image "' + src + '". Check that it is available and allows image export.'); }
  };
  const paragraph = async (node: JSONContent, { width, size, gap }: Place): Promise<Box[]> => {
    const parts: Box[] = [], runs: ContentText[] = [];
    const flush = () => {
      if (!runs.length) return;
      // Code is smaller, but a line with nothing else on it is as high as any other.
      if (runs.every(run => run.font === 'Mono')) runs.forEach(run => { run.lineHeight = 1.6 / .85; });
      parts.push({ node: { text: runs.splice(0) }, top: gap, bottom: gap });
    };
    for (const child of node.content || []) {
      if (child.type === 'image') { flush(); parts.push(await picture(child, width)); }
      else runs.push(...inline(child, size, 'Text'));
    }
    flush();
    return parts.length ? parts : [{ node: { text: ' ' }, top: gap, bottom: gap }];
  };
  const heading = async (node: JSONContent, { width }: Place): Promise<Box[]> => {
    const level = Number(node.attrs?.level || 1), { size, font, top, bottom } = headings[level - 1], serif = font === 'Serif';
    const images = (node.content || []).filter(child => child.type === 'image'), text = (node.content || []).filter(child => child.type !== 'image').flatMap(child => inline(child, size, font));
    return [
      { node: { text: text.length ? text : ' ', font, ...type(size), ...(serif ? { characterSpacing: px(-.5) } : {}), lineHeight: serif ? 1.25 : 1.4, color: serif ? ink.strong : ink.text, headlineLevel: level }, top, bottom },
      ...await Promise.all(images.map(image => picture(image, width))),
    ];
  };
  /** The body of a component, whose first and last paragraph have margins of their own. */
  const region = async (node: JSONContent | undefined, place: Place) => {
    const body = await blocks(node?.content, place);
    if (body[0] && node?.content?.[0].type === 'paragraph') body[0].top = Math.min(body[0].top, 5);
    if (node?.content?.[node.content.length - 1].type === 'paragraph' && body.length) body[body.length - 1].bottom = 0;
    return body;
  };
  const line = (text: string, size: number, height: number, style: object): Block => ({ text: printable(text, 'Text'), ...type(size), lineHeight: height / size, ...style });
  /** Long code ends with a few lines that move to the next page together with the bottom of their panel. */
  const code = (text: string, size: number, lineHeight: number, color: string): Block => {
    const lines = text.replace(/\t/g, '  ').split('\n'), end = lines.length > LONG_CODE ? lines.length - 3 : lines.length;
    const part = (from: number, to: number) => ({ text: printable(lines.slice(from, to).join('\n') || ' ', 'Mono'), preserveLeadingSpaces: true });
    return { stack: [part(0, end), ...(end < lines.length ? [{ ...part(end, lines.length), headlineLevel: 7 }] : [])], font: 'Mono', fontSize: px(size), characterSpacing: 0, lineHeight, color };
  };
  /** Short code stays in one piece. Longer code only moves to a new page when there is hardly any room left. */
  const unbroken = (text: string, index: number) => text.split('\n').length > LONG_CODE ? { id: 'long-code-' + index } : { unbreakable: true };
  let longCode = 0;

  async function block(node: JSONContent, place: Place): Promise<Box[]> {
    const { width, size } = place;
    switch (node.type) {
      case 'frontmatter': case 'mdxjsEsm': return [];
      case 'paragraph': return paragraph(node, place);
      case 'heading': return heading(node, place);
      case 'text': case 'inlineSource': return [{ node: { text: inline(node, size, 'Text') }, top: 0, bottom: 0 }];
      case 'image': return [await picture(node, width)];
      case 'codeBlock': {
        const text = plainText(node);
        return [{ node: { ...panel({ width, radius: 12, columns: [[{ fill: ink.panel, content: { stack: [
          line(node.attrs?.language || 'Plain text', 11, 14, { color: ink.muted, margin: space(20, 0, 12, 13) }),
          { ...code(text, 13, 1.6, ink['code-block']), margin: space(17, 0, 17, 5) },
        ] } }]] }), ...unbroken(text, longCode++) }, top: 20, bottom: 20 }];
      }
      case 'mdxFlowExpression': case 'mdxJsxFlowElement': case 'verbatim': {
        const text = String(node.attrs?.value || '');
        return [{ node: { ...panel({ width, radius: 7, line: ink.line, columns: [[{ content: { stack: [
          line(sourceLabels[node.type], 11, 14, { color: ink.muted, margin: space(10, 0, 10, 8) }),
          { ...code(text, 11, 1.7, ink.soft), margin: space(10, 0, 10, 4) },
        ] } }]] }), ...unbroken(text, longCode++) }, top: 12, bottom: 12 }];
      }
      case 'horizontalRule': return [{ node: { canvas: [{ type: 'rect', x: 0, y: 0, w: width, h: px(1), color: ink.line, lineWidth: 0 }] }, top: 24, bottom: 24 }];
      case 'bulletList': case 'orderedList': {
        const items = (await Promise.all((node.content || []).map(async item => flow(await blocks(item.content, { ...place, width: width - px(27), gap: 4 })))))
          .map(({ stack, top, bottom }) => ({ node: { stack }, top: Math.max(6, top), bottom: Math.max(6, bottom) }));
        if (!items.length) return [];
        const { stack, top, bottom } = flow(items), start = Number(node.attrs?.start || 1), ordered = node.type === 'orderedList';
        // pdfmake indents by the width of the widest marker, such as "9. ". The rest makes the text start at 27px.
        const marker = (ordered ? .62 * String(start + items.length - 1).length : .62) + .5;
        const list = { markerColor: ink.muted, margin: space(Math.max(0, 27 - marker * size), 0, 0, 0) };
        return [{ node: { stack: [ordered ? { ol: stack, start, ...list } : { ul: stack, type: 'disc', ...list }] }, top: Math.max(14, top), bottom: Math.max(14, bottom) }];
      }
      case 'taskList': {
        const items = (node.content || []).map(async (item): Promise<Box> => {
          const { stack, top, bottom } = flow(await blocks(item.content, { ...place, width: width - px(30), gap: 4 }));
          return { node: { columns: [
            { stack: [{ ...checkbox(!!item.attrs?.checked), margin: space(2, 4 + (size * 1.6 - 18) / 2, 0, 0) }], width: px(30) },
            { stack, width: '*', margin: space(0, top, 0, bottom) },
          ], columnGap: 0 }, top: 6, bottom: 6 };
        });
        const { stack, top, bottom } = flow(await Promise.all(items));
        return [{ node: { stack }, top: Math.max(14, top), bottom: Math.max(14, bottom) }];
      }
      case 'blockquote': {
        const { stack, top, bottom } = flow(await blocks(node.content, { ...place, width: width - px(20), gap: 6 }));
        return [{ node: quote(stack), top: Math.max(21, top), bottom: Math.max(21, bottom) }];
      }
      case 'table': {
        const rows = node.content || [], columns = Math.max(0, ...rows.map(row => row.content?.length || 0));
        if (!columns) return [];
        const body: TableCell[][] = await Promise.all(rows.map(async row => Promise.all((row.content || []).map(async cell => {
          const header = cell.type === 'tableHeader', { stack, top, bottom } = flow(await blocks(cell.content, { width: width / columns - px(25), size: 14, gap: 3 }));
          return { stack, ...type(14), alignment: cell.attrs?.align || 'left', margin: space(12, 8 + top, 12, 8 + bottom), ...(header ? { font: 'Medium', fillColor: ink.panel } : {}) };
        }))));
        return [{ node: { table: { widths: Array(columns).fill('*'), body, headerRows: rows[0]?.content?.every(cell => cell.type === 'tableHeader') ? 1 : 0 }, layout: grid }, top: 22, bottom: 22 }];
      }
      case 'drawio': {
        const xml = String(node.attrs?.value || '');
        if (!xml.trim()) return [{ node: { text: 'Empty diagram', ...type(13), color: ink.soft }, top: 24, bottom: 24 }];
        const image = await drawPreview(drawio, xml, false, 'png');
        return [{ node: { image: image.src, fit: [Math.min(width, px(diagramWidth(node.attrs?.meta) || image.width)), PICTURE_HEIGHT], alignment: 'center' }, top: 24, bottom: 24 }];
      }
      case 'Callout': {
        const [name, body] = node.content || [], { stack, top, bottom } = flow(await region(body, { width: width - px(63), size: 14, gap: 13 })), text = plainText(name);
        return [{ node: { ...panel({ width, radius: 10, line: ink['callout-line'], columns: [[{ fill: ink['callout-bg'], content: { ...type(14), margin: space(44, 4, 17, 6), stack: [
          { svg: calloutIcon(attribute(node, 'type')), width: px(17), relativePosition: { x: px(-29), y: px(2) } },
          ...(text ? [line(text, 14, 20, { font: 'Medium' })] : []),
          { stack, margin: space(0, text ? top : 0, 0, bottom) },
        ] } }]] }), unbreakable: true }, top: 20, bottom: 20 }];
      }
      case 'Cards': {
        const cards = node.content || [], gap = 13, inner = (width - px(gap)) / 2 - px(38), rows: Box[] = [];
        const sections = await Promise.all(cards.map(async card => {
          const [name, body] = card.content || [], { stack, top, bottom } = flow(await region(body, { width: inner, size: 14, gap: 13 })), text = plainText(name);
          return [{ content: { ...type(14), color: ink.soft, margin: space(18, 9, 18, 9), stack: [
            ...(text ? [line(text, 15, 21, { font: 'Medium', color: ink.strong, margin: space(0, 0, 16, 0) })] : []),
            { stack, margin: space(0, top, 0, bottom) },
          ] } }];
        }));
        for (let i = 0; i < cards.length; i += 2) rows.push({ node: { ...panel({ width, radius: 10, line: ink.line, height: 130, gap, columns: [sections[i], sections[i + 1]], mark: arrow }), unbreakable: true }, top: gap, bottom: gap });
        return rows.length ? [{ node: { stack: flow(rows).stack }, top: 20, bottom: 20 }] : [];
      }
      // The editor shows one tab at a time. Here they follow each other, each below its label.
      case 'Tabs': {
        const sections = await Promise.all((node.content || []).map(async (tab, i, tabs) => {
          const [name, body] = tab.content || [], { stack, top, bottom } = flow(await region(body, { width: width - px(38), size: 14, gap: 13 })), last = i === tabs.length - 1;
          return [
            { fill: ink.panel, content: line(plainText(name) || 'Tab', 12, i ? 44 : 26, { font: 'Medium', color: ink.strong, headlineLevel: 7, margin: space(18, 0, 18, i ? 0 : 9) }) },
            { content: { ...type(14), stack, margin: space(18, 15 + top, 18, 15 + bottom - (last ? 9 : 0)) } },
          ];
        }));
        return sections.length ? [{ node: { ...panel({ width, radius: 9, line: ink.line, columns: [sections.flat()] }), unbreakable: true }, top: 20, bottom: 20 }] : [];
      }
      default: return blocks(node.content, place);
    }
  }
  const page = flow(await blocks(doc.content, { width: PAGE_WIDTH, size: 16, gap: 13 }));
  if (page.stack[0]) page.stack[0] = { ...page.stack[0], margin: space(0, Math.min(page.top, 20), 0, 0) };
  return {
    info: { title, creator: 'Inkdive' }, pageSize: 'A4', pageMargins: [PAGE_MARGIN, 42, PAGE_MARGIN, 42],
    defaultStyle: { font: 'Text', ...type(16), lineHeight: 1.6, lineHeightMode: 'css', color: ink.text },
    content: page.stack,
    footer: number => ({ text: String(number), alignment: 'center', fontSize: 8, color: ink.muted, margin: [0, 14, 0, 0] }),
    pageBreakBefore: (node, container) => {
      // Headings, tab labels and the end of long code stay with what follows them.
      if (String(node.id || '').startsWith('long-code-')) return node.pageNumbers.length > 1 && node.startPosition.verticalRatio > .8;
      return !!node.headlineLevel && !container.getFollowingNodesOnPage().length && !!container.getNodesOnNextPage().length;
    },
  };
}

const fontFiles = import.meta.glob<string>('../assets/fonts/{Inter,Gelasio,NotoSansMono,NotoSansSymbols2}-*.ttf', { query: '?inline', import: 'default' });
const family = (normal: string, bold = normal, italics = normal, bolditalics = bold) => ({ normal, bold, italics, bolditalics });
const fonts: Record<Font | 'Symbols', ReturnType<typeof family>> = {
  Text: family('Inter-Regular.ttf', 'Inter-SemiBold.ttf', 'Inter-Italic.ttf', 'Inter-SemiBoldItalic.ttf'),
  Medium: family('Inter-Medium.ttf', 'Inter-SemiBold.ttf', 'Inter-Italic.ttf', 'Inter-SemiBoldItalic.ttf'),
  Serif: family('Gelasio-Regular.ttf', 'Gelasio-Bold.ttf', 'Gelasio-Italic.ttf', 'Gelasio-BoldItalic.ttf'),
  Mono: family('NotoSansMono-Regular.ttf'),
  Symbols: family('NotoSansSymbols2-Regular.ttf'),
};

export async function createPdf(options: Options): Promise<Blob> {
  const [{ default: pdfMake }, definition, files] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    pdfDefinition(options),
    Promise.all(Object.entries(fontFiles).map(async ([path, load]) => [path.split('/').pop()!, (await load()).split(',')[1]] as const)),
  ]);
  pdfMake.addVirtualFileSystem(Object.fromEntries(files));
  pdfMake.addFonts(fonts);
  return pdfMake.createPdf(definition).getBlob();
}
