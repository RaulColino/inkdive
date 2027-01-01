import { defaultLabels } from '../labels';
import type { EditorLabels } from '../labels';

/** Leave out what draw.io writes about itself and the window, so that only real changes show up in version control. */
export function cleanXml(xml: string): string {
  return xml.trim()
    .replace(/^<mxfile\b[^>]*>/, tag => tag.replace(/ (?:host|agent|modified|version|etag)="[^"]*"/g, ''))
    .replace(/<mxGraphModel\b[^>]*>/g, tag => tag.replace(/ (?:dx|dy)="[^"]*"/g, ''));
}

/** Text for people who do not see the diagram: the words in it. */
export function describe(xml: string, labels: Pick<EditorLabels, 'diagram' | 'diagramWith'> = defaultLabels): string {
  const tree = new DOMParser().parseFromString(xml, 'text/xml'), words: string[] = [];
  for (const cell of tree.querySelectorAll('mxCell[value], [label]')) {
    const html = cell.getAttribute('label') ?? cell.getAttribute('value') ?? '';
    const text = new DOMParser().parseFromString(html.replace(/<br|<\/?(?:div|p|li)\b/gi, ' $&'), 'text/html').body.textContent!.replace(/\s+/g, ' ').trim();
    if (text && !words.includes(text)) words.push(text);
  }
  return words.length ? labels.diagramWith(words.slice(0, 30).join(', ')) : labels.diagram;
}

/** The width in a line such as ```drawio width=640 */
export const widthOf = (meta: string | null) => Number(meta?.match(/(?:^|\s)width=["']?(\d+)/)?.[1]) || undefined;
