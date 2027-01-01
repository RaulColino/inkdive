import { describe, expect, it } from 'vitest';
import { createEngine, diagrams, parse, serialize, withDiagramPng } from './index';
import { diagramNodes, outdatedPngs, settingOf, withSetting } from './diagrams';

const fence = '`'.repeat(3), drawing = (id: string) => `<mxfile><diagram id="${id}">7Vhdb</diagram></mxfile>`;
const block = (id: string, info = 'drawio', indent = '') => [fence + info, drawing(id), fence].map(line => indent + line).join('\n');
const page = `#  Odd  #\n\n\n${block('a', 'drawio alt="Entidad-relación" width=640')}\n\n*  one\n*  two\n\n- Step\n\n${block('b', 'drawio', '  ')}\n\n<Callout type="warn">\n  Careful.\n\n${block('c', 'drawio png=media/old', '  ')}\n</Callout>\n\n> Quoted\n>\n${block('d', 'drawio', '> ')}\n\n<Unknown   x />\n`;

describe('the diagrams of a page', () => {
  it('are listed in the order of the page, with those inside lists, components, and quotes', () => {
    expect(diagrams(page)).toEqual([
      { xml: drawing('a'), meta: 'alt="Entidad-relación" width=640' },
      { xml: drawing('b'), meta: null },
      { xml: drawing('c'), meta: 'png=media/old', png: 'media/old' },
      { xml: drawing('d'), meta: null },
    ]);
    expect(diagrams('# No diagram\n\n```js\nlet a;\n```\n')).toEqual([]);
  });
  it('include those in your own components only when the engine knows them', () => {
    const source = `<Steps>\n  <Step>\n${block('e', 'drawio', '    ')}\n  </Step>\n</Steps>\n`;
    expect(diagrams(source)).toEqual([]);
    expect(createEngine([{ name: 'Steps', child: 'Step' }, { name: 'Step', body: true }]).diagrams(source)).toEqual([{ xml: drawing('e'), meta: null }]);
  });
  it('cannot be listed in a page that MDX cannot read', () => {
    expect(() => diagrams('Text with n1<n2.\n')).toThrow();
  });
});

describe('the PNG of a diagram', () => {
  it('is written after the word drawio, in front of the settings that are kept', () => {
    const written = withDiagramPng(page, 0, 'media/1');
    expect(written).toBe(page.replace('drawio alt=', 'drawio png=media/1 alt='));
    expect(diagrams(written)[0]).toEqual({ xml: drawing('a'), meta: 'png=media/1 alt="Entidad-relación" width=640', png: 'media/1' });
    // What a server that reads the page finds.
    expect(parse(written).doc.content![1]).toEqual({ type: 'drawio', attrs: { value: drawing('a'), meta: 'png=media/1 alt="Entidad-relación" width=640' } });
  });
  it('changes one line, also for a diagram inside a list, a component, or a quote', () => {
    expect(withDiagramPng(page, 1, 'media/2')).toBe(page.replace(`  ${fence}drawio\n`, `  ${fence}drawio png=media/2\n`));
    expect(withDiagramPng(page, 2, 'media/3')).toBe(page.replace('png=media/old', 'png=media/3'));
    expect(withDiagramPng(page, 3, 'media/4')).toBe(page.replace(`> ${fence}drawio\n`, `> ${fence}drawio png=media/4\n`));
  });
  it('can be written for every diagram, one after the other', () => {
    const written = diagrams(page).reduce((source, _, index) => withDiagramPng(source, index, 'media/' + index), page);
    expect(diagrams(written).map(diagram => diagram.png)).toEqual(['media/0', 'media/1', 'media/2', 'media/3']);
    expect(written.replace(/ ?png=media\/\d/g, '')).toBe(page.replace(' png=media/old', ''));
  });
  it('stays the same text when it is written again', () => {
    const written = withDiagramPng(page, 2, 'media/old');
    expect(written).toBe(page);
    expect(withDiagramPng(withDiagramPng(page, 0, 'media/1'), 0, 'media/1')).toBe(withDiagramPng(page, 0, 'media/1'));
  });
  it('is removed without a path', () => {
    expect(withDiagramPng(page, 2, undefined)).toBe(page.replace(' png=media/old', ''));
    expect(withDiagramPng(page, 2, '')).toBe(page.replace(' png=media/old', ''));
    expect(withDiagramPng(page, 1, undefined)).toBe(page);
  });
  it('keeps Windows line endings and a byte order mark', () => {
    expect(withDiagramPng(`# A\r\n\r\n${block('a').replace(/\n/g, '\r\n')}\r\n`, 0, 'media/1')).toBe(`# A\r\n\r\n${block('a', 'drawio png=media/1').replace(/\n/g, '\r\n')}\r\n`);
    expect(withDiagramPng(`\uFEFF${block('a')}\n`, 0, 'media/1')).toBe(`\uFEFF${block('a', 'drawio png=media/1')}\n`);
  });
  it('writes the block around the diagram as the editor does, and no other block', () => {
    const source = `*   One\n\n    ${fence}${fence[0]}drawio   width=5\n    ${drawing('a')}\n    ${fence}${fence[0]}\n\n#  Odd  #\n`;
    expect(withDiagramPng(source, 0, 'media/1')).toBe(`* One\n\n  ${fence}drawio png=media/1 width=5\n  ${drawing('a')}\n  ${fence}\n\n#  Odd  #\n`);
  });
  it('refuses a diagram that is not there, and a path that would break the line', () => {
    expect(() => withDiagramPng(page, 4, 'media/1')).toThrow('no diagram number 4');
    expect(() => withDiagramPng(page, 0, 'media/"1"')).toThrow('quotes or line breaks');
    expect(() => withDiagramPng(page, 0, 'media/1\n')).toThrow('quotes or line breaks');
  });
});

describe('a picture that shows another drawing', () => {
  const diagram = (xml: string, png?: string) => ({ xml, meta: png ? 'png=' + png : null, ...png && { png } });
  it('is found by its path: the page had it with a drawing that is not this one', () => {
    const before = [diagram('A', 'media/1'), diagram('B', 'media/2'), diagram('C')];
    expect(outdatedPngs(before, before)).toEqual([]);
    expect(outdatedPngs(before, [diagram('A2', 'media/1'), diagram('B', 'media/2'), diagram('C2')])).toEqual([0]);
    // In another order, with one removed and one added.
    expect(outdatedPngs(before, [diagram('D'), diagram('B2', 'media/2'), diagram('A', 'media/1')])).toEqual([1]);
  });
  it('is not one that the page did not have, or that still stands by its drawing', () => {
    const before = [diagram('A', 'media/1')];
    // A new picture for a new drawing, and a picture for a diagram that had none.
    expect(outdatedPngs(before, [diagram('A2', 'media/9')])).toEqual([]);
    expect(outdatedPngs([diagram('A')], [diagram('A', 'media/1')])).toEqual([]);
    // A copy with another drawing has the wrong picture, and the diagram that it was copied from keeps its own.
    expect(outdatedPngs(before, [diagram('A', 'media/1'), diagram('A2', 'media/1')])).toEqual([1]);
    expect(outdatedPngs([], [diagram('A', 'media/1')])).toEqual([]);
  });
});

describe('a host that publishes a page', () => {
  /** As in the README: draw and store a picture for each diagram without one, then write the paths into the newest text. */
  async function withPictures(latest: () => string, store: (xml: string) => Promise<string>) {
    const paths = new Map<string, string>();
    for (const { xml, png } of diagrams(latest())) {
      if (png || paths.has(xml)) continue;
      paths.set(xml, await store(xml));
    }
    let text = latest();
    diagrams(text).forEach(({ xml, png }, index) => {
      const path = paths.get(xml);
      if (!png && path) text = withDiagramPng(text, index, path);
    });
    return text;
  }
  it('gives every diagram a picture once, also while people keep typing', async () => {
    let text = `Intro.\n\n${block('a')}\n\n${block('b', 'drawio png=media/kept')}\n\n${block('a', 'drawio width=5')}\n\n${block('c')}\n`;
    const stored: string[] = [];
    const written = await withPictures(() => text, async xml => {
      stored.push(xml);
      // Meanwhile a paragraph is typed, and the last diagram is drawn again.
      text = text.replace('Intro.', 'Intro, and more.').replace(drawing('c'), drawing('d'));
      return 'media/' + stored.length;
    });
    expect(stored).toEqual([drawing('a'), drawing('c')]);
    expect(written).toBe(`Intro, and more.\n\n${block('a', 'drawio png=media/1')}\n\n${block('b', 'drawio png=media/kept')}\n\n${block('a', 'drawio png=media/1 width=5')}\n\n${block('d')}\n`);
    // The diagram that changed still needs a picture, and a second round draws only that one.
    expect(diagrams(written).filter(diagram => !diagram.png)).toEqual([{ xml: drawing('d'), meta: null }]);
    text = written;
    expect(await withPictures(() => text, async () => 'media/3')).toBe(written.replace(block('d'), block('d', 'drawio png=media/3')));
  });
});

describe('settings on the first line of a code block', () => {
  it('are read like the pages of a site read them', () => {
    const meta = 'png=media/1 alt="Diagrama con png=otro dentro" width=640 {1,3}';
    expect([settingOf(meta, 'png'), settingOf(meta, 'alt'), settingOf(meta, 'width'), settingOf(meta, 'title'), settingOf(null, 'png')]).toEqual(['media/1', 'Diagrama con png=otro dentro', '640', undefined, undefined]);
    expect(settingOf('png=first png=last', 'png')).toBe('last');
  });
  it('are written without touching the others', () => {
    expect(withSetting(null, 'png', 'media/1')).toBe('png=media/1');
    expect(withSetting('width=640', 'png', 'media/1')).toBe('png=media/1 width=640');
    expect(withSetting('alt="see png=x"  png=old {1,3}', 'png', 'media/1')).toBe('alt="see png=x"  png=media/1 {1,3}');
    expect(withSetting('alt="see png=x"', 'png', undefined)).toBe('alt="see png=x"');
    expect(withSetting('png=a alt="b" png=c', 'png', 'media/1')).toBe('png=media/1 alt="b"');
    expect(withSetting('alt="b"', 'alt', 'two words')).toBe('alt="two words"');
  });
  it('hold a description, also with characters that a first line cannot hold as they are', () => {
    // The page of this file has a diagram at the top, in a list, in a component, and in a quote.
    const descriptions = ['Esquema', 'Entidad-relación de usuarios', 'usa `SELECT *`', '`', '``` ~~~', 'AT&amp;T y R&D', '&copy;', 'a\\b', 'a \\* b', '\\', 'x=1', 'png=media/9', '{x} <y> [z]', 'a | b', '“entre comillas”', "it's", '日本語', '# a', 'a  b'];
    for (const description of descriptions) for (const index of [0, 1, 2, 3]) {
      const { doc, snapshot } = parse(page), node = diagramNodes(doc)[index], before = node.attrs!.meta;
      node.attrs!.meta = withSetting(before, 'alt', description);
      const written = serialize(doc, snapshot), read = diagrams(written)[index];
      expect([settingOf(read.meta, 'alt'), read.png, read.xml], `${description} in ${JSON.stringify(written)}`).toEqual([description, settingOf(before, 'png'), drawing('abcd'[index])]);
      // And without it, the diagram is as it was. The first one had a description before.
      const again = parse(written), same = diagramNodes(again.doc)[index];
      same.attrs!.meta = withSetting(same.attrs!.meta, 'alt', undefined);
      expect(diagrams(serialize(again.doc, again.snapshot))).toEqual(diagrams(index ? page : page.replace('alt="Entidad-relación" ', '')));
    }
    // One word needs no quotes, and both ways are read the same.
    expect([withSetting('width=640', 'alt', 'Esquema'), settingOf('alt=Esquema width=640', 'alt'), settingOf('alt="Esquema" width=640', 'alt')]).toEqual(['alt=Esquema width=640', 'Esquema', 'Esquema']);
    expect(() => withSetting(null, 'alt', 'The "Save" button')).toThrow('quotes or line breaks');
  });
  it('are removed with the space in front of them', () => {
    expect(withSetting('png=media/1', 'png', undefined)).toBeNull();
    expect(withSetting('png=media/1 alt="b"', 'png', undefined)).toBe('alt="b"');
    expect(withSetting('alt="b" png=media/1 width=5', 'png', undefined)).toBe('alt="b" width=5');
    expect(withSetting('alt="b" png=media/1', 'png', undefined)).toBe('alt="b"');
    expect(withSetting(null, 'png', undefined)).toBeNull();
  });
});
