import type { Content, ContentAttachment, ContentSection, ContentText, CustomTableLayout, TableCell } from 'pdfmake/interfaces';

/** The light theme of packages/inkdive/src/styles.css, because pages are white. A test compares the two. */
export const ink = {
  text: '#33322e', strong: '#1b1a17', muted: '#75736a', soft: '#66645b', line: '#e2e0d8', 'line-strong': '#cbc8bd', panel: '#f6f5f1',
  link: '#2b5f94', 'code-bg': '#f0eee8', code: '#4a4337', 'code-block': '#3f5c33', 'callout-bg': '#f1f6fb', 'callout-line': '#d5e3f0',
  check: '#1f5f9e', 'check-tick': '#fff', 'check-line': '#75736a', info: '#2f6fab', warn: '#94630f', error: '#b3403a', success: '#3c7a3a',
};

export const PAGE_MARGIN = 48;
/** The width of the text on an A4 page. */
export const PAGE_WIDTH = 595.28 - 2 * PAGE_MARGIN;
/** The editor's text is 727px wide: 855px, less 64px of padding on each side. Everything else is scaled with it. */
export const px = (value: number) => value * PAGE_WIDTH / 727;

/** Space around a block, from CSS pixels, in the order that pdfmake uses. */
export const space = (left: number, top: number, right: number, bottom: number): [number, number, number, number] => [px(left), px(top), px(right), px(bottom)];

/** Text of a size in CSS pixels. Inter is a little wider than the system font, so its letters stand closer together. */
export const type = (size: number) => ({ fontSize: px(size), characterSpacing: px(size >= 16 ? -.3 : size >= 14 ? -.15 : 0) });

/** Text and its font. Where the editor's font lacks a character, the browser finds another one, and so does this. */
export type Font = 'Text' | 'Medium' | 'Serif' | 'Mono';
const missing: Partial<Record<Font, string>> = {
  Serif: '[^\\n\\u0020-\\u017f\\u0192\\u01a0\\u01a1\\u01af\\u01b0\\u0218-\\u021b\\u0300-\\u036f\\u1e00-\\u1e97\\u1ea0-\\u1ef9\\u2010-\\u2015\\u2018-\\u201e\\u2020-\\u2022\\u2026\\u2030\\u2032\\u2033\\u2039\\u203a\\u2044\\u20ac\\u2122\\u2190-\\u2193]',
  Mono: '[\\u2160-\\u217f\\u2196-\\u2199\\u21a9\\u21aa\\u21b0-\\u21b5\\u21ba\\u21bb\\u21de-\\u21ea\\u2211\\u2303-\\u2305\\u2318\\u2325-\\u2327\\u232b\\u2380\\u2387\\u238b\\u23ce\\u23cf\\u2460-\\u24ff\\u2605\\u2606\\u2661\\u2665\\u26a0\\u2713\\u2717\\u2764]',
};
export function printable(text: string, font: Font): ContentText[] {
  const other = missing[font], parts = text.replace(/\u00ad/g, '').split(new RegExp('([☐☑✔]+' + (other ? '|(?:(?![☐☑✔])' + other + ')+' : '') + ')', 'u'));
  return parts.map((part, i) => i % 2 ? { text: part, font: /[☐☑✔]/u.test(part) ? 'Symbols' : 'Text' } : { text: part }).filter(part => part.text);
}

/** A block with its margins in CSS pixels. They are kept apart from it, because neighbors share them. */
export type Block = Exclude<Content, string | number | Content[] | ContentAttachment | ContentSection>;
export interface Box { node: Block; top: number; bottom: number }
export interface Flow { stack: Block[]; top: number; bottom: number }
/** Puts blocks below each other. As in CSS, the larger of two adjacent margins counts, and the outer ones are left to the container. */
export const flow = (boxes: Box[]): Flow => ({
  stack: boxes.map(({ node, top }, i) => ({ ...node, margin: space(0, i ? Math.max(boxes[i - 1].bottom, top) : 0, 0, 0) })),
  top: boxes[0]?.top ?? 0, bottom: boxes[boxes.length - 1]?.bottom ?? 0,
});

const plain: CustomTableLayout = { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 };
export const grid: CustomTableLayout = { ...plain, hLineWidth: () => px(1), vLineWidth: () => px(1), hLineColor: () => ink.line, vLineColor: () => ink.line };
export const quote = (stack: Block[]): Block => ({
  table: { widths: ['*'], body: [[{ stack, color: ink.soft }]] },
  layout: { ...plain, vLineWidth: i => i ? 0 : px(3), vLineColor: () => ink['line-strong'], paddingLeft: () => px(17) },
});

const OVERLAP = .5;
interface Section { content: Block; fill?: string }
interface Panel {
  /** The outer width in points. The other sizes are in CSS pixels. */
  width: number; radius: number; line?: string; height?: number;
  /** Panels next to each other, with sections that a line separates. All have the same number of sections. */
  columns: (Section[] | undefined)[];
  gap?: number;
  /** Drawn from the bottom right corner. */
  mark?: () => { points: [number, number][]; color: string; width: number }[];
}
/** A box with round corners. Tables have square ones, so the first and last row draw the corners. The content starts below them. */
export function panel({ width, radius, line, height, columns, gap = 0, mark }: Panel): Block {
  const r = px(radius), border = line ? px(1) : 0, inner = (width - px(gap) * (columns.length - 1)) / columns.length - 2 * border;
  const left = -border / 2, right = inner + border / 2, curve = r - border / 2, sections = columns[0]!.length;
  const open: [boolean, boolean, boolean, boolean] = [false, false, false, false], blank = (): TableCell => ({ stack: [], border: open });
  const row = (cell: (column: Section[]) => TableCell): TableCell[] => columns.flatMap((column, i) => [
    ...(i ? [blank()] : []),
    column ? cell(column) : blank(),
  ]);
  const paint = (fill?: string) => ({ ...(fill ? { color: fill } : {}), ...(line ? { lineColor: line, lineWidth: border } : { lineWidth: 0 }) });
  const sides: [boolean, boolean, boolean, boolean] = [!!line, true, !!line, true];
  return {
    table: {
      widths: columns.flatMap((_, i) => i ? [px(gap), inner] : [inner]),
      heights: index => height && index === 1 ? px(height) - 2 * r : 'auto',
      body: [
        // The corners reach a little into the content, so that no seam shows between them.
        row(column => ({ border: open, margin: [0, 0, 0, -OVERLAP], canvas: [{ type: 'path', ...paint(column[0].fill), d: `M ${left} ${r + OVERLAP} L ${left} ${r} A ${curve} ${curve} 0 0 1 ${left + curve} ${border / 2} L ${right - curve} ${border / 2} A ${curve} ${curve} 0 0 1 ${right} ${r} L ${right} ${r + OVERLAP}` }] })),
        ...Array.from({ length: sections }, (_, i) => row(column => ({ stack: [column[i].content], border: sides, fillColor: column[i].fill }))),
        row(column => ({ border: open, canvas: [
          { type: 'path', ...paint(column[sections - 1].fill), d: `M ${left} ${-OVERLAP} L ${left} 0 A ${curve} ${curve} 0 0 0 ${left + curve} ${r - border / 2} L ${right - curve} ${r - border / 2} A ${curve} ${curve} 0 0 0 ${right} 0 L ${right} ${-OVERLAP}` },
          ...(mark?.() || []).map(({ points, color, width: lineWidth }) => ({ type: 'polyline' as const, lineColor: color, lineWidth: px(lineWidth), lineCap: 'round' as const, lineJoin: 'round' as const, points: points.map(([x, y]) => ({ x: inner - px(x), y: r - border - px(y) })) })),
        ] })),
      ],
    },
    layout: { ...plain, vLineWidth: () => border, vLineColor: () => line || null, hLineWidth: i => i > 1 && i <= sections ? border : 0, hLineColor: () => line || null } as CustomTableLayout,
  };
}
/** The arrow in the corner of a card. */
export const arrow = () => ([[[7, 7], [17, 7], [17, 17]], [[7, 17], [17, 7]]] as [number, number][][]).map(points => ({
  points: points.map(([x, y]) => [15 + 16 - x * 16 / 24, 15 + 16 - y * 16 / 24] as [number, number]), color: ink.muted, width: 1.55 * 16 / 24,
}));

export const checkbox = (checked: boolean): Block => ({
  canvas: checked ? [
    { type: 'rect', x: 0, y: 0, w: px(18), h: px(18), r: px(5), color: ink.check, lineWidth: 0 },
    { type: 'polyline', closePath: true, color: ink['check-tick'], lineWidth: 0, points: [[16, 44], [5, 57], [39, 87], [95, 24], [83, 12], [38, 61]].map(([x, y]) => ({ x: px(3 + x * .12), y: px(3 + y * .12) })) },
  ] : [{ type: 'rect', x: px(1), y: px(1), w: px(16), h: px(16), r: px(4), lineColor: ink['check-line'], lineWidth: px(2) }],
});

/** The editor's icons, from Lucide. */
const icons = {
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  error: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  success: '<path d="M20 6 9 17l-5-5"/>',
};
export function calloutIcon(type: string) {
  const known = type in icons ? type as keyof typeof icons : 'info';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${ink[known]}" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${icons[known]}</svg>`;
}
