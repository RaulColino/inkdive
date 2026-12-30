/** Leave out what draw.io writes about itself and the window, so that only real changes show up in version control. */
export function cleanXml(xml: string): string {
  return xml.trim()
    .replace(/^<mxfile\b[^>]*>/, tag => tag.replace(/ (?:host|agent|modified|version|etag)="[^"]*"/g, ''))
    .replace(/<mxGraphModel\b[^>]*>/g, tag => tag.replace(/ (?:dx|dy)="[^"]*"/g, ''));
}

/** Text for people who do not see the diagram: the labels in it. */
export function describe(xml: string): string {
  const tree = new DOMParser().parseFromString(xml, 'text/xml'), labels: string[] = [];
  for (const cell of tree.querySelectorAll('mxCell[value], [label]')) {
    const html = cell.getAttribute('label') ?? cell.getAttribute('value') ?? '';
    const text = new DOMParser().parseFromString(html.replace(/<br|<\/?(?:div|p|li)\b/gi, ' $&'), 'text/html').body.textContent!.replace(/\s+/g, ' ').trim();
    if (text && !labels.includes(text)) labels.push(text);
  }
  return labels.length ? 'Diagram: ' + labels.slice(0, 30).join(', ') : 'Diagram';
}

/** The width in a line such as ```drawio width=640 */
export const widthOf = (meta: string | null) => Number(meta?.match(/(?:^|\s)width=["']?(\d+)/)?.[1]) || undefined;
