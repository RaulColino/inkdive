// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { DocumentEditor } from '../editor/DocumentEditor';
import { DEFAULT_HANDLE_VISIBILITY } from '../editor/handles';
import { defaultEngine, parse, serialize } from '../engine';
import { button, click, editorOf, render, wait } from '../test/dom';
import { closeDrawio, drawDiagram, DrawingError, labelsEs } from '../index';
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
  expect(broken.host.querySelector('textarea')!.value).toContain('broken');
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
  expect(view.host.querySelector('button[aria-label="Edit diagram"]')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
  await click(view.host.querySelector('[aria-label="Insert block"]'));
  expect(button(view.host, 'Diagram')).toBeUndefined();
  await view.unmount();
});
