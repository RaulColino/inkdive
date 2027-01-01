// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { DocumentEditor } from '../editor/DocumentEditor';
import { DEFAULT_HANDLE_VISIBILITY } from '../editor/handles';
import { defaultEngine, parse, serialize } from '../engine';
import { button, click, editorOf, render, sourceOf, wait } from '../test/dom';
import { closeDrawio, drawDiagram, DrawingError, labelsEs } from '../index';
import { withCurlyQuotes } from './DiagramBlock';
import { frameAddress } from './protocol';
import { cleanXml, describe as labels, widthOf } from './xml';

const xml = (label: string, extra = '', view = '') => `<mxfile${extra}>\n  <diagram id="a" name="Page-1">\n    <mxGraphModel${view} grid="1">\n      <root>\n        <mxCell id="0" />\n        <mxCell id="2" value="${label}" vertex="1" />\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>`;
const fence = '`'.repeat(3), page = (diagram: string, info = 'drawio') => `# Title\n\n${fence}${info}\n${diagram}\n${fence}\n\nAfter.\n`;

/** The start of a PNG file, which says how wide the picture is. */
const png = (width: number) => 'data:image/png;base64,' + btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0' + String.fromCharCode(width >> 8, width & 255) + '\0\0\0\x64');
/** Answers like draw.io does, for every frame on the page. */
function fakeDrawio({ unreadable = '' } = {}) {
  const sent: Array<{ action: string; xml?: string; theme?: string; format?: string; scale?: number; background?: string }> = [], frames = new Map<Window, { xml: string }>();
  const reply = (source: Window, message: object) => window.dispatchEvent(new MessageEvent('message', { source, data: JSON.stringify(message) }));
  const own = (text: string) => (text || '<mxfile><diagram/></mxfile>').replace('<mxfile>', '<mxfile host="127.0.0.1" version="33">').replace('<mxGraphModel grid', '<mxGraphModel dx="12" dy="9" grid').replace(/ \/>/g, '/>');
  const answer = (source: Window, message: any) => {
    sent.push(message);
    const state = frames.get(source)!;
    if (message.action === 'load') { state.xml = message.xml === unreadable ? '' : message.xml; reply(source, { event: 'load', xml: message.xml }); }
    if (message.action === 'invokeAction') reply(source, { event: 'save', xml: own(state.xml) });
    if (message.action === 'export') reply(source, { event: 'export', message, xml: own(state.xml), data: message.format === 'svg' ? 'data:image/svg+xml;base64,' + btoa(`<svg style="" width="${state.xml ? 300 : 1}px" height="50px"/>`) : message.format === 'png' ? png(state.xml ? 600 : 1) : undefined });
  };
  const start = () => {
    for (const element of document.querySelectorAll('iframe')) {
      const source = element.contentWindow!;
      if (frames.has(source)) continue;
      frames.set(source, { xml: '' });
      source.postMessage = ((data: string) => { setTimeout(() => answer(source, JSON.parse(data))); }) as typeof source.postMessage;
      reply(source, { event: 'init' });
    }
  };
  const timer = setInterval(start, 5);
  return {
    sent, stop: () => clearInterval(timer),
    /** What drawing in the open dialog does. */
    draw: async (text: string) => { const source = document.querySelector<HTMLIFrameElement>('dialog iframe')!.contentWindow!; frames.get(source)!.xml = text; await act(async () => { reply(source, { event: 'autosave', xml: own(text) }); }); await wait(); },
  };
}
const finish = async () => { await click(button(document.querySelector('dialog')!, 'Done')); await wait(600); };
const editDiagram = async (host: Element) => {
  await act(async () => host.querySelector('.ink-diagram')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
};
let address = 0, drawio: ReturnType<typeof fakeDrawio> | undefined;
afterEach(() => { drawio?.stop(); document.body.innerHTML = ''; });
async function open(source: string, props = {}) {
  const changes: string[] = [];
  function Page() {
    const [text, setText] = useState(source), [mode, setMode] = useState<'visual' | 'source'>('visual');
    return <DocumentEditor document={{ path: 'a.mdx', source: text, mode }} engine={defaultEngine} active theme="dark" drawio={`https://drawio.test/${++address}/`} handleVisibility={DEFAULT_HANDLE_VISIBILITY} onMode={setMode} onChange={next => { changes.push(next); setText(next); }} {...props}/>;
  }
  const view = await render(<Page/>);
  await wait(120);
  return { ...view, changes, latest: () => changes.at(-1) ?? source };
}

test('diagrams keep their exact text, and their width when they change', () => {
  const source = page(xml('Idea').replace(/ \/>/g, '/>'), 'drawio width=644'), { doc, snapshot } = parse(source);
  expect(doc.content![1].type).toBe('drawio');
  expect(serialize(doc, snapshot)).toBe(source);
  doc.content![1].attrs!.value = xml('Plan');
  expect(serialize(doc, snapshot)).toBe(page(xml('Plan'), 'drawio width=644'));
  // Other blocks can change without touching the diagram, also inside a list.
  const nested = `- One\n\n  ${fence}drawio\n  <mxfile/>\n  ${fence}\n- Two\n`, list = parse(nested);
  expect(list.doc.content![0].content![0].content![1]).toMatchObject({ type: 'drawio', attrs: { value: '<mxfile/>' } });
  expect(serialize(list.doc, list.snapshot)).toBe(nested);
});
test('only the drawing itself is written, without details about the window', () => {
  expect(cleanXml(xml('Idea', ' host="app" modified="2026" agent="x" etag="y" version="33" pages="2"', ' dx="600" dy="360"') + '\n')).toBe(xml('Idea', ' pages="2"'));
  expect(labels(xml('Idea').replace('<root>', '<root><UserObject label="&lt;b&gt;Big&lt;/b&gt;&lt;br&gt;plan" id="9" />'))).toBe('Diagram: Big plan, Idea');
  expect(labels('not xml')).toBe('Diagram');
  expect([widthOf('width=644'), widthOf('title="a" width="20"'), widthOf('maxwidth=5'), widthOf(null)]).toEqual([644, 20, undefined, undefined]);
});
test('a copy of draw.io can have its own options', () => {
  const url = new URL(frameAddress('https://example.com/drawio/?lang=es', false));
  expect([url.pathname, url.searchParams.get('lang'), url.searchParams.get('embed'), url.searchParams.get('dark')]).toEqual(['/drawio/', 'es', '1', '0']);
});
test('shows a diagram, and opening it changes nothing', async () => {
  drawio = fakeDrawio();
  const view = await open(page(xml('Idea'), 'drawio width=640')), image = view.host.querySelector('img')!;
  expect([image.alt, image.width]).toEqual(['Diagram: Idea', 640]);
  expect(drawio.sent.find(message => message.action === 'export')?.theme).toBe('dark');
  expect(view.host.querySelector('button[aria-label="Edit diagram"]')).toBeNull();
  await editDiagram(view.host);
  await wait();
  expect(document.querySelector('dialog')).toBeTruthy();
  await finish();
  expect(document.querySelector('dialog')).toBeNull();
  expect(view.changes).toEqual([]);
  await view.unmount();
});
test('writes each change to the page, and undo brings the diagram back', async () => {
  drawio = fakeDrawio();
  const source = page(xml('Idea')), view = await open(source);
  await editDiagram(view.host);
  await wait();
  await drawio.draw(xml('Plan'));
  expect(view.latest()).toBe(page(xml('Plan').replace(/ \/>/g, '/>')));
  await finish();
  expect(view.host.querySelector('img')!.alt).toBe('Diagram: Plan');
  await act(async () => { editorOf(view.host).commands.undo(); });
  expect(view.latest()).toBe(source);
  await view.unmount();
});
test('forgets the picture of a diagram when the drawing changes, and undo brings it back', async () => {
  drawio = fakeDrawio();
  const source = page(xml('Idea'), 'drawio png=media/1 alt="An idea" width=640'), view = await open(source);
  await editDiagram(view.host);
  await wait();
  await finish();
  expect(view.changes).toEqual([]);
  await editDiagram(view.host);
  await wait();
  await drawio.draw(xml('Plan'));
  expect(view.latest()).toBe(page(xml('Plan').replace(/ \/>/g, '/>'), 'drawio alt="An idea" width=640'));
  await finish();
  await act(async () => { editorOf(view.host).commands.undo(); });
  expect(view.latest()).toBe(source);
  await view.unmount();
});
const described = (host: Element) => host.querySelector<HTMLTextAreaElement>('.ink-diagram textarea')!;
/** What a keyboard does: the field has the new text and the caret, and then it says so. */
const type = (field: HTMLTextAreaElement, text: string, caret = text.length) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
  field.setSelectionRange(caret, caret);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
test('describes a diagram in a field below it, as alt on its first line, and keeps its picture', async () => {
  drawio = fakeDrawio();
  const source = page(xml('Idea'), 'drawio png=media/1 width=640'), view = await open(source), field = described(view.host);
  expect([field.value, field.getAttribute('aria-label'), view.host.querySelector('img')!.alt]).toEqual(['', 'Description of the diagram', 'Diagram: Idea']);
  // A diagram can do without a description, so the empty field has a hint and no warning sign.
  const box = field.closest('.ink-description')!;
  expect([document.getElementById(field.getAttribute('aria-describedby')!)!.textContent, box.querySelector('svg'), box.className]).toEqual(['Describe this diagram for people who cannot see it. Optional.', null, 'ink-description ink-empty']);
  field.focus();
  await type(field, 'Esquema');
  expect(view.latest()).toBe(page(xml('Idea'), 'drawio alt=Esquema png=media/1 width=640'));
  await type(field, 'Esquema de tablas');
  expect(view.latest()).toBe(page(xml('Idea'), 'drawio alt="Esquema de tablas" png=media/1 width=640'));
  expect([view.host.querySelector('img')!.alt, box.querySelector('.ink-description-hint'), document.activeElement === field, described(view.host) === field]).toEqual(['Esquema de tablas', null, true, true]);
  // One step back for the burst of typing, with the keyboard still in the field.
  await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })); });
  expect([view.latest(), field.value]).toEqual([source, '']);
  await act(async () => { editorOf(view.host).commands.redo(); });
  expect(field.value).toBe('Esquema de tablas');
  // An emptied field takes the setting away, and the diagram is written as it was.
  await type(field, '');
  expect(view.latest()).toBe(source);
  expect(view.changes.every(text => text.includes('png=media/1 width=640'))).toBe(true);
  await view.unmount();
});
test('writes a description where the setting stands, and curly quotes for straight ones', async () => {
  drawio = fakeDrawio();
  const view = await open(page(xml('Idea'), 'drawio png=media/1 alt="Old" width=640')), field = described(view.host);
  expect(field.value).toBe('Old');
  // A setting ends at a straight quote, and it is one line.
  await type(field, 'The "Save" button', 5);
  expect([field.value, field.selectionStart, view.latest()]).toEqual(['The “Save” button', 5, page(xml('Idea'), 'drawio png=media/1 alt="The “Save” button" width=640')]);
  await type(field, 'Tabla "users"\ny su clave "id"');
  expect([field.value, view.latest()]).toEqual(['Tabla “users” y su clave “id”', page(xml('Idea'), 'drawio png=media/1 alt="Tabla “users” y su clave “id”" width=640')]);
  expect(['"a"', 'a "b" c', '("a")', '5" wide', '"', 'a\r\n  b', '¿"Qué"?'].map(withCurlyQuotes)).toEqual(['“a”', 'a “b” c', '(“a”)', '5” wide', '“', 'a b', '¿“Qué”?']);
  // Characters that a first line cannot hold as they are come back as they were typed.
  for (const description of ['usa `SELECT *`', 'AT&amp;T y R&D', 'a\\b \\* c', 'x=1 {y} <z> [w]', 'png=media/9']) {
    await type(field, description);
    expect(parse(view.latest()).doc.content![1].attrs, description).toEqual({ value: xml('Idea'), meta: `png=media/1 alt=${/\s/.test(description) ? `"${description}"` : description} width=640` });
  }
  await view.unmount();
});
test('a double-click in the description does not open draw.io, and Enter goes on below the diagram', async () => {
  drawio = fakeDrawio();
  const view = await open(page(xml('Idea'))), field = described(view.host), editor = editorOf(view.host);
  await act(async () => { field.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
  await wait();
  expect(document.querySelector('dialog')).toBeNull();
  field.focus();
  await type(field, 'Una idea');
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  await act(async () => { field.dispatchEvent(enter); });
  // The text below the diagram is not empty, so a line is opened above it.
  expect([enter.defaultPrevented, document.activeElement === editor.view.dom, editor.state.selection.$from.index(0), editor.state.doc.childCount]).toEqual([true, true, 2, 4]);
  await act(async () => editor.view.dispatch(editor.state.tr.insertText('Below.')));
  expect(view.latest()).toBe(page(xml('Idea'), 'drawio alt="Una idea"').replace('After.', 'Below.\n\nAfter.'));
  // Opening the drawing still takes a double-click on the diagram itself.
  await editDiagram(view.host);
  await wait();
  expect(document.querySelector('dialog')).toBeTruthy();
  await finish();
  await view.unmount();
});
const toSource = async (host: Element) => { if (!button(host, 'MDX source')) await click(host.querySelector('[aria-label="More tools"]')); await click(button(host, 'MDX source')); };
const toPage = async (host: Element) => { await click(button(host, 'Visual editing')); await wait(120); };
/** What typing in source view does. */
const rewrite = (host: Element, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(sourceOf(host), text);
  sourceOf(host).dispatchEvent(new Event('input', { bubbles: true }));
});
const block = (label: string, info: string, indent = '') => [fence + info, ...xml(label).split('\n'), fence].map(line => indent + line).join('\n');
test('forgets the picture of a diagram whose drawing was changed by hand in source view', async () => {
  drawio = fakeDrawio();
  const source = `# Title\n\n${block('Idea', 'drawio png=media/1 alt="An idea" width=640')}\n\n${block('Other', 'drawio png=media/2')}\n\n- Item\n\n${block('Nested', 'drawio png=media/3', '  ')}\n`;
  const view = await open(source, { embedded: true });
  await toSource(view.host);
  // The first and the third drawing change. The second diagram only gets a description.
  const typed = source.replace('value="Idea"', 'value="Plan"').replace('value="Nested"', 'value="Moved"').replace('drawio png=media/2', 'drawio png=media/2 alt="Other"');
  await rewrite(view.host, typed);
  // Nothing changes under the hands of someone who is typing.
  expect([view.latest(), sourceOf(view.host).value]).toEqual([typed, typed]);
  await toPage(view.host);
  const written = typed.replace('drawio png=media/1 alt=', 'drawio alt=').replace('drawio png=media/3', 'drawio');
  expect(view.latest()).toBe(written);
  expect(view.changes.slice(-2)).toEqual([typed, written]);
  expect([...view.host.querySelectorAll<HTMLImageElement>('.ink-diagram img')].map(image => image.alt)).toEqual(['An idea', 'Other', 'Diagram: Moved']);
  // The page starts a new history there, so undo cannot bring the old picture back.
  await act(async () => { editorOf(view.host).commands.undo(); });
  expect(view.latest()).toBe(written);
  await toSource(view.host);
  expect(sourceOf(view.host).value).toBe(written);
  // A drawing that was changed before has no picture to lose, and going back changes nothing more.
  await rewrite(view.host, written.replace('value="Plan"', 'value="Plan B"'));
  await toPage(view.host);
  expect(view.latest()).toBe(written.replace('value="Plan"', 'value="Plan B"'));
  await view.unmount();
});
test('keeps the picture of a diagram when its drawing is the same, or when a new picture came with the new drawing', async () => {
  drawio = fakeDrawio();
  const source = `# Title\n\n${block('Idea', 'drawio png=media/1')}\n\nAfter.\n`, view = await open(source, { embedded: true });
  await toSource(view.host);
  // Other text, and the first line of the diagram.
  let typed = source.replace('# Title', '# Another title').replace('drawio png=media/1', 'drawio   png=media/1 width=300');
  await rewrite(view.host, typed);
  await toPage(view.host);
  expect([view.latest(), view.changes.length]).toEqual([typed, 1]);
  // A new drawing with a picture of its own, and a copy of the diagram with another drawing: only the copy has the wrong picture.
  await toSource(view.host);
  typed = typed.replace('value="Idea"', 'value="Plan"').replace('png=media/1', 'png=media/7') + `\n${block('Plan', 'drawio png=media/7')}\n\n${block('Copy', 'drawio png=media/7')}\n`;
  await rewrite(view.host, typed);
  await toPage(view.host);
  expect(view.latest()).toBe(typed);
  await toSource(view.host);
  await rewrite(view.host, typed.replace('value="Copy"', 'value="Changed copy"'));
  await toPage(view.host);
  const [before, copy] = typed.replace('value="Copy"', 'value="Changed copy"').split(/(?=```drawio png=media\/7\n(?:.*\n){5}.*Changed copy)/);
  expect(view.latest()).toBe(before + copy.replace('drawio png=media/7', 'drawio'));
  expect(before).toContain('png=media/7\n');
  await view.unmount();
});
test('keeps a change that arrives just after pressing Done', async () => {
  drawio = fakeDrawio();
  const view = await open(page(xml('Idea')));
  await editDiagram(view.host);
  await wait();
  await click(button(document.querySelector('dialog')!, 'Done'));
  await drawio.draw(xml('Moved'));
  await wait(500);
  expect(document.querySelector('dialog')).toBeNull();
  expect(view.latest()).toContain('Moved');
  await view.unmount();
});
test('ignores messages that do not come from its draw.io', async () => {
  drawio = fakeDrawio();
  const view = await open(page(xml('Idea')));
  await editDiagram(view.host);
  await wait();
  await act(async () => { window.dispatchEvent(new MessageEvent('message', { source: window, data: JSON.stringify({ event: 'autosave', xml: xml('Forged') }) })); });
  expect(view.changes).toEqual([]);
  await view.unmount();
});
test('inserts a diagram and opens it at once', async () => {
  drawio = fakeDrawio();
  const view = await open('Text.\n'), editor = editorOf(view.host);
  await act(async () => { editor.commands.setTextSelection(6); });
  await click(view.host.querySelector('[aria-label="Insert block"]'));
  await click(button(view.host, 'Diagram'));
  await wait();
  expect(document.querySelector('dialog')).toBeTruthy();
  await drawio.draw(xml('New'));
  expect(view.latest()).toBe(`Text.\n\n${fence}drawio\n${xml('New').replace(/ \/>/g, '/>')}\n${fence}\n`);
  await view.unmount();
});
test('says when a diagram is empty or cannot be read, and keeps its text', async () => {
  drawio = fakeDrawio({ unreadable: 'broken' });
  const empty = await open(page('')), broken = await open(page('broken'));
  expect(empty.host.textContent).toContain('Empty diagram');
  // It might have been compressed, with formulas that take a moment.
  await wait(500);
  expect(broken.host.querySelector('[role=alert]')!.textContent).toBe('draw.io cannot read this diagram.');
  await click(button(broken.host, 'Edit source'));
  expect(sourceOf(broken.host).value).toContain('broken');
  expect(broken.changes).toEqual([]);
  await empty.unmount(); await broken.unmount();
});
test('draws a diagram as a PNG on white, and closes draw.io when asked', async () => {
  drawio = fakeDrawio({ unreadable: 'broken' });
  const copy = `https://drawio.test/${++address}/`, picture = await drawDiagram(xml('Idea'), copy);
  expect(picture.type).toBe('image/png');
  expect(String.fromCharCode(...new Uint8Array(await picture.arrayBuffer()).slice(0, 4))).toBe('\x89PNG');
  expect(drawio.sent.filter(message => message.action === 'export')).toEqual([expect.objectContaining({ format: 'png', theme: 'light', scale: 2, background: '#ffffff' })]);
  expect(new URL(document.querySelector('iframe')!.src).searchParams.get('dark')).toBe('0');
  // Each request is drawn again, so a changed copy of draw.io or a repaired file shows.
  await drawDiagram(xml('Idea'), copy);
  expect(drawio.sent.filter(message => message.action === 'export')).toHaveLength(2);
  closeDrawio();
  expect(document.querySelector('iframe')).toBeNull();
  await expect(drawDiagram(' \n', copy)).rejects.toThrow('This diagram is empty.');
  expect(document.querySelector('iframe')).toBeNull();
  await expect(drawDiagram('broken', copy)).rejects.toThrow('draw.io cannot read this diagram.');
});
test('says why there is no PNG in a way that a site can translate', async () => {
  drawio = fakeDrawio({ unreadable: 'broken' });
  const copy = `https://drawio.test/${++address}/`, reasons: string[] = [];
  for (const drawing of ['', 'broken']) {
    const error = await drawDiagram(drawing, copy).then(() => undefined, (problem: unknown) => problem);
    expect(error).toBeInstanceOf(DrawingError);
    reasons.push(labelsEs[(error as DrawingError).reason]);
  }
  expect(reasons).toEqual(['Este diagrama está vacío.', 'draw.io no puede leer este diagrama.']);
});
test('wraps malformed base64 from draw.io in DrawingError(drawioUnreadable)', async () => {
  const copy = `https://drawio.test/${++address}/`;
  const reply = (source: Window, message: object) => window.dispatchEvent(new MessageEvent('message', { source, data: JSON.stringify(message) }));
  const timer = setInterval(() => {
    for (const element of document.querySelectorAll('iframe')) {
      const source = element.contentWindow!;
      if ((source as any).__badBase64) continue;
      (source as any).__badBase64 = true;
      source.postMessage = ((data: string) => {
        const message = JSON.parse(data);
        if (message.action === 'export') setTimeout(() => reply(source, { event: 'export', message, xml: '<mxfile/>', data: 'data:image/png;base64,!!!not-base64!!!' }));
      }) as typeof source.postMessage;
      reply(source, { event: 'init' });
    }
  }, 5);
  try {
    const error = await drawDiagram(xml('Idea'), copy).then(() => undefined, (problem: unknown) => problem);
    expect(error).toBeInstanceOf(DrawingError);
    expect((error as DrawingError).reason).toBe('drawioUnreadable');
  } finally {
    clearInterval(timer);
    closeDrawio();
  }
});
test('closing draw.io waits for the pictures that are being drawn', async () => {
  drawio = fakeDrawio();
  const copy = `https://drawio.test/${++address}/`, first = drawDiagram(xml('One'), copy), second = drawDiagram(xml('Two'), copy);
  closeDrawio();
  expect(document.querySelector('iframe')).not.toBeNull();
  expect([(await first).type, (await second).type]).toEqual(['image/png', 'image/png']);
  await wait(0);
  expect(document.querySelector('iframe')).toBeNull();
});
test('without draw.io, a diagram is kept as source and nothing is loaded', async () => {
  const view = await open(page(xml('Idea')), { drawio: undefined });
  expect(view.host.textContent).toContain('draw.io diagram');
  // Its description is a setting of the page, so that can still be written.
  await type(described(view.host), 'Una idea');
  expect(view.latest()).toBe(page(xml('Idea'), 'drawio alt="Una idea"'));
  expect(view.host.querySelector('button[aria-label="Edit diagram"]')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
  await click(view.host.querySelector('[aria-label="Insert block"]'));
  expect(button(view.host, 'Diagram')).toBeUndefined();
  await view.unmount();
});
