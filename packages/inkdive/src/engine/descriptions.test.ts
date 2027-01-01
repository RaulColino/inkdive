import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from './index';

const images = (node: JSONContent): JSONContent[] => node.type === 'image' ? [node] : (node.content || []).flatMap(images);
/** The page after its first image got this description in the editor: the image is changed in place, and the rest keeps its source. */
function described(page: string, alt: string | null): string {
  const { doc, snapshot } = parse(page);
  images(doc)[0].attrs!.alt = alt;
  return serialize(doc, snapshot);
}
const read = (page: string) => images(parse(page).doc)[0].attrs!.alt;

/** Where an image can stand. The last two write emphasis with _, and have a definition, which gives [x] a meaning. */
const pages = {
  'on a line of its own': '#  Odd  #\n\n![](media/1)\n\n<Unknown   x />\n',
  'in a sentence': 'Before ![](media/1) after, with\na second line.\n',
  'in a list': '*   One\n*   ![](media/1)\n',
  'in a quote': '> Quoted\n>\n> ![](media/1)\n',
  'in a component': '<Callout title="T">\n  ![](media/1)\n</Callout>\n',
  'in a table': '| A | B |\n| - | - |\n| ![](media/1) | 2 |\n',
  'in a heading': '## ![](media/1)\n',
  'in a link': '[![](media/1 "Title")](https://example.com)\n',
  'with _ for emphasis': 'Some _emphasis_ and __strong__ text.\n\n![](media/1)\n',
  'with a definition': 'See [the site][x] and [x].\n\n![](media/1)\n\n[x]: https://example.com\n',
  'with Windows line endings': 'One.\r\n\r\n![](media/1)\r\n',
};
const special = [
  'a ] b', 'a [ b', '[a]', ']', '[', '\\', 'a\\', '\\a', 'a \\ b', 'a\\]b', 'a\\[b', 'a\\\\b', '\\\\', '\\]', '\\*', '\\_', '\\`',
  '*a*', '**a**', '***a***', '_a_', '__a__', 'snake_case_name', 'a*b*c', 'a * b', '*', '_', '`a`', '``a`', 'a ` b', '`', '``',
  '![x](y)', '[x](y)', '[x][x]', '[x]', '[x]: y', 'x', '](', 'a](b', '(a)', 'a)b(c', '[^1]',
  '<b>', '</b>', '<Callout>', '<!-- x -->', '{x}', 'a {b} c', '{', '}', '<', '>', 'a < b', 'a > b',
  'a | b', '|', '# a', '> a', '- a', '1. a', '---', '+a', '=', 'a=b', '~a~', '~~a~~', 'x^2', '$a$', 'a:b', 'a!b', '!',
  'a & b', 'AT&amp;T', '&copy;', '&#35;', 'a "b" c', "a 'b' c", 'https://example.com', 'www.example.com', 'a@b.co',
  ' a', 'a ', 'a  b', 'a\tb', 'á é ñ ü ¿?', '日本語', '😀', 'import x', 'export y',
  'The [red] "Save" button: ] [link](x) {value} <Callout> *now* `x` \\ ñ',
];

describe('the description of an image', () => {
  it('is written as ![description](path), and no other block changes', () => {
    expect(described(pages['on a line of its own'], 'Esquema de tablas')).toBe('#  Odd  #\n\n![Esquema de tablas](media/1)\n\n<Unknown   x />\n');
    expect(described(pages['in a sentence'], 'Logo')).toBe('Before ![Logo](media/1) after, with\na second line.\n');
    expect(described(pages['in a link'], 'Logo')).toBe('[![Logo](media/1 "Title")](https://example.com)\n');
    expect(described(pages['with Windows line endings'], 'Logo')).toBe('One.\r\n\r\n![Logo](media/1)\r\n');
  });
  it('is left out when it is empty, and then the image is as it was', () => {
    for (const page of Object.values(pages)) {
      expect(read(page)).toBeNull();
      expect(described(page, null)).toBe(page);
      expect(read(described(described(page, 'x'), null))).toBeNull();
    }
    expect(described(described(pages['on a line of its own'], 'x'), null)).toBe(pages['on a line of its own']);
  });
  it('comes back unchanged when it has characters that are special in Markdown', () => {
    for (const [where, page] of Object.entries(pages)) for (const alt of special) {
      const written = described(page, alt);
      expect(read(written), `${JSON.stringify(alt)} ${where}: ${JSON.stringify(written)}`).toBe(alt);
      // Reading and writing again changes nothing, and neither does a second description over the first.
      expect(read(described(written, alt))).toBe(alt);
      expect(read(described(written, 'plain'))).toBe('plain');
    }
  });
  it('can be missed by a site that reads the page, as the README shows', () => {
    const imagesIn = (node: JSONContent): JSONContent[] => node.type === 'image' ? [node] : (node.content ?? []).flatMap(imagesIn);
    const undescribed = (page: string) => imagesIn(parse(page).doc).filter(image => !image.attrs!.alt?.trim()).map(image => image.attrs!.src);
    expect(undescribed('![Logo](a.png)\n\n- ![](b.png)\n\n> ![ ](c.png)\n\n| A |\n| - |\n| ![](d.png) |\n\n<Callout>\n  ![](e.png) and ![Plan](f.png)\n</Callout>\n')).toEqual(['b.png', 'c.png', 'd.png', 'e.png']);
  });
  it('comes back unchanged for any mix of those characters', () => {
    // The same mixes on every run.
    let seed = 20270101;
    const random = (below: number) => Math.floor((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000 * below);
    const alphabet = [...'[]\\*_`!(){}<>|&#;:"\'~^=+-./ ab1ñ'], places = Object.entries(pages);
    for (let round = 0; round < 1500; round++) {
      const alt = Array.from({ length: 1 + random(9) }, () => alphabet[random(alphabet.length)]).join('').trim();
      if (!alt) continue;
      const [where, page] = places[round % places.length], written = described(page, alt);
      expect(read(written), `${JSON.stringify(alt)} ${where}: ${JSON.stringify(written)}`).toBe(alt);
    }
  });
});
