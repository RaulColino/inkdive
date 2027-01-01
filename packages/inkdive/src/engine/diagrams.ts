import type { JSONContent } from '@tiptap/core';

/** A draw.io diagram in a page: a code block with the language `drawio`. */
export interface Diagram {
  /** The drawing, as draw.io writes it. */
  xml: string;
  /** The rest of the first line, after the word `drawio`. `null` when there is nothing. */
  meta: string | null;
  /** The `png` setting on that line: the path of a picture of this drawing. Left out when there is none. */
  png?: string;
}

// The first line of a code block can have settings after the language: `name=value`, or `name="two words"`.
const setting = /(\s*)([A-Za-z][\w-]*)=(?:"([^"]*)"|(\S+))/g;

/** The value of a setting. When it is there twice, the last one counts. */
export function settingOf(meta: string | null | undefined, name: string): string | undefined {
  let value: string | undefined;
  for (const match of (meta ?? '').matchAll(setting)) if (match[2] === name) value = match[3] ?? match[4];
  return value;
}
/** The same line with one setting written where it stands, or else in front. `undefined` removes it. Everything else stays as it is. */
export function withSetting(meta: string | null | undefined, name: string, value: string | undefined): string | null {
  if (value !== undefined && /["\r\n]/.test(value)) throw new Error('Inkdive: a setting cannot contain quotes or line breaks.');
  const written = value === undefined ? '' : name + '=' + (value && !/\s/.test(value) ? value : '"' + value + '"');
  let placed = false;
  const rest = (meta ?? '').replace(setting, (all, space: string, key: string) => {
    if (key !== name) return all;
    // A setting that is there twice is written once.
    if (!written || placed) return '';
    placed = true;
    return space + written;
  }).trimStart();
  return (placed || !written ? rest : written + (rest && ' ' + rest)) || null;
}

/** The diagrams of a page, in the order of the page, with those inside lists, quotes, and components. */
export const diagramNodes = (node: JSONContent): JSONContent[] => node.type === 'drawio' ? [node] : (node.content || []).flatMap(diagramNodes);
export function diagramOf({ attrs }: JSONContent): Diagram {
  const meta: string | null = attrs?.meta ?? null, png = settingOf(meta, 'png');
  return { xml: String(attrs?.value ?? ''), meta, ...png && { png } };
}
/**
 * The places in `now` of the diagrams whose picture shows another drawing: `before` had a diagram with that `png`, and
 * its drawing was not this one. A `png` that `before` did not have stays: it came along with its drawing.
 */
export function outdatedPngs(before: Diagram[], now: Diagram[]): number[] {
  const had = (png: string, xml?: string) => before.some(diagram => diagram.png === png && (xml === undefined || diagram.xml === xml));
  return now.flatMap(({ xml, png }, index) => png && had(png) && !had(png, xml) ? [index] : []);
}
