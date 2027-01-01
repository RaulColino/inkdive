// @vitest-environment jsdom
import { act, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { DocumentEditor } from './editor/DocumentEditor';
import { ErrorBoundary } from './ErrorBoundary';
import { defaultEngine } from './engine';
import { defaultLabels, drawDiagram, DrawingError, InkdiveEditor, labelsEs } from './index';
import type { EditorLabels, InkdiveEditorProps } from './index';
import { button, click, editorOf, render, typeAt, wait } from './test/dom';

let host: HTMLElement, unmount = async () => {};
const open = async (props: InkdiveEditorProps) => { await unmount(); ({ host, unmount } = await render(<InkdiveEditor {...props}/>)); };
const named = (label: string) => document.querySelector(`[aria-label="${label}"]`);
const entries = (menu: string) => [...document.querySelectorAll(menu + ' [role=menuitem]')].map(entry => entry.textContent);
const press = (key: string) => act(async () => { editorOf(host).view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const fence = '`'.repeat(3);
afterEach(async () => { await unmount(); unmount = async () => {}; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

it('is in English unless it gets labels', async () => {
  await open({ defaultValue: 'One.\n', onSave: () => {} });
  expect(host.querySelector('.ink-status')!.textContent).toBe('Saved');
  expect(editorOf(host).view.dom.getAttribute('aria-label')).toBe('Document editor');
  await click(named('Insert block'));
  expect(entries('.ink-insert-menu')).toEqual(['Body', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote', 'Code block', 'Divider', 'Callout', 'Cards', 'Tabs']);
});
it('can be in Spanish, from the first page a server renders', async () => {
  expect(renderToString(<InkdiveEditor labels={labelsEs}/>)).toContain('>Cargando<');
  await open({ defaultValue: 'Uno.\n', labels: labelsEs, onSave: () => {} });
  expect(host.querySelector('.ink-status')!.textContent).toBe('Guardado');
  expect(editorOf(host).view.dom.getAttribute('aria-label')).toBe('Editor del documento');
  await click(named('Más herramientas'));
  expect(host.querySelector('.ink-word-count')!.textContent).toBe('1 palabra · 5 caracteres');
});
it('keeps English for the texts that are left out', async () => {
  // Astro turns the functions of an .astro file into null.
  await open({ defaultValue: 'One.\n', onSave: () => {}, labels: { saved: 'Publicado', undo: undefined, heading: null as never } });
  expect(host.querySelector('.ink-status')!.textContent).toBe('Publicado');
  await click(named('More tools'));
  expect(button(host, 'Undo')).toBeTruthy();
  await click(named('Insert block'));
  expect(button(host, 'Heading 1')).toBeTruthy();
});
it('changes language without starting the page again', async () => {
  let set: (labels?: EditorLabels) => void = () => {};
  function Page() { const [labels, setLabels] = useState<EditorLabels>(); set = setLabels; return <InkdiveEditor defaultValue={'One.\n'} labels={labels}/>; }
  ({ host, unmount } = await render(<Page/>));
  const editor = editorOf(host);
  await typeAt(editor, 1, 'X');
  await act(async () => set(labelsEs)); await wait();
  expect(editorOf(host)).toBe(editor);
  expect(editor.getText()).toContain('XOne.');
  expect(editor.view.dom.getAttribute('aria-label')).toBe('Editor del documento');
  expect(named('Insertar imagen')).toBeTruthy();
  await act(async () => {
    editor.chain().focus().setTextSelection(editor.state.doc.content.size - 1).splitBlock().insertContent('/código').run();
  });
  await wait();
  expect(entries('.ink-slash-menu')).toEqual(['Bloque de código']);
  await press('Enter');
  await wait();
  expect(editor.getJSON().content!.map(node => node.type)).toContain('codeBlock');
});

it('has the same blocks in the Spanish menus, and they write the same MDX', async () => {
  const insert = async (labels: EditorLabels, menu: string, name: string) => {
    const onChange = vi.fn();
    await open({ defaultValue: 'Uno.\n', labels, onChange, drawio: 'https://drawio.test/' });
    await act(async () => { editorOf(host).commands.setTextSelection(5); });
    await click(named(menu));
    await click(button(host, name));
    return onChange.mock.lastCall?.[0];
  };
  const blocks = ['heading', 'quote', 'codeBlock', 'diagram', 'divider', 'Callout', 'Cards', 'Tabs'], lists = ['bulletedList', 'numberedList', 'checklist'];
  const nameOf = (labels: EditorLabels, id: string) => id === 'heading' ? labels.heading(2) : (labels as unknown as Record<string, string>)[id] ?? id;
  for (const id of [...blocks, ...lists]) {
    const menu = lists.includes(id) ? 'list' : 'insertBlock';
    const english = await insert(defaultLabels, defaultLabels[menu], nameOf(defaultLabels, id)), spanish = await insert(labelsEs, labelsEs[menu], nameOf(labelsEs, id));
    expect(english, id).toBeTruthy();
    expect(spanish, id).toBe(english.replace('// Your example', '// Tu ejemplo'));
  }
  await open({ defaultValue: 'Uno.\n', labels: labelsEs });
  await click(named('Insertar tabla'));
  expect(host.querySelector('.ink-prose table')).toBeTruthy();
});
it('finds blocks after a slash by the names that people see', async () => {
  const search = async (typed: string, labels?: Partial<EditorLabels>) => { await open({ labels }); await typeAt(editorOf(host), 1, typed); return entries('.ink-slash-menu'); };
  expect(await search('/lista', labelsEs)).toEqual(['Lista con viñetas', 'Lista numerada', 'Lista de tareas']);
  expect(await search('/viñ', labelsEs)).toEqual(['Lista con viñetas']);
  // With accents, without them, and in capitals.
  for (const typed of ['/código', '/codigo', '/CÓDIGO']) expect(await search(typed, labelsEs), typed).toEqual(['Bloque de código']);
  expect(await search('/quote', labelsEs)).toEqual([]);
  await search('/título 2', labelsEs); await press('Enter'); await wait();
  expect(editorOf(host).getJSON().content![0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
  // Any character of a name can be typed.
  expect(await search("/d'à-c", { quote: "Bloc d'à-côté" })).toEqual(["Bloc d'à-côté"]);
  expect(await search('/quo')).toEqual(['Quote']);
  expect(await search('/é')).toEqual([]); expect(document.querySelector('.ink-slash-menu')).toBeNull();
});

it('has every text in Spanish', () => {
  // Every function also works with these two numbers.
  const texts = (labels: EditorLabels) => Object.entries(labels).map(([name, text]) => [name, typeof text === 'string' ? text : (text as (...values: number[]) => string)(7, 9)]);
  const english = Object.fromEntries(texts(defaultLabels));
  expect(texts(labelsEs).filter(([name, text]) => text === english[name])).toEqual([]);
  for (const [name, text] of texts(labelsEs)) if (typeof labelsEs[name as keyof EditorLabels] === 'function') expect(text, name).toContain('7');
});
it('leaves no text in English, and uses every label', async () => {
  // Each Spanish text carries its name, so a text that does not come from the labels stands out. The pages only contain numbers.
  const labels = Object.fromEntries(Object.entries(labelsEs).map(([name, text]) => [name, typeof text === 'string' ? `⟦${name}:${text}⟧` : (...values: never[]) => `⟦${name}:${(text as (...values: never[]) => string)(...values)}⟧`])) as unknown as EditorLabels;
  const languages = ['typescript', 'javascript', 'tsx', 'jsx', 'json', 'bash', 'python', 'rust', 'css', 'html', 'sql', 'text'], names = ['Callout', 'Cards', 'Tabs', 'Note', 'draw.io', '/'];
  const used = new Set<string>(), strays = new Set<string>();
  const check = (text: string) => {
    for (const [, name] of text.matchAll(/⟦(\w+):/g)) used.add(name);
    const rest = text.replace(/⟦[^⟧]*⟧|\.mdx$/g, '').trim();
    if (!/^[\d\s]*$/.test(rest) && ![...languages, ...names].includes(rest)) strays.add(rest);
  };
  const look = () => {
    // <pre> and <textarea> show the source of the page.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, node => node.parentElement!.closest('pre,textarea') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
    while (walker.nextNode()) check(walker.currentNode.textContent!);
    for (const element of document.body.querySelectorAll('*')) for (const name of ['aria-label', 'aria-description', 'aria-roledescription', 'title', 'placeholder', 'alt']) check(element.getAttribute(name) ?? '');
  };
  const choose = async (element: Element | null | undefined) => { await click(element); look(); };
  const show = async (props: InkdiveEditorProps) => { await open({ labels, saveDelay: 60, ...props }); look(); };

  // Every kind of block. The handles beside a block only appear where the page has a size.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 100, right: 400, bottom: 130, width: 300, height: 30 } as DOMRect);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } });
  await show({
    handles: { hover: true, options: true, focused: true }, components: [{ name: 'Note', body: true, template: '<Note>\n  1\n</Note>' }],
    resolveImage: src => src === '1.png' ? Promise.reject(new Error()) : new Promise(() => {}),
    defaultValue: `---\ntitle: 1\n---\n\nimport A from './a';\n\n1234 5678\n\n- [ ] 1\n\n${fence}\n1\n${fence}\n\n![1](1.png) ![](2.png)\n\n<Callout title="1">\n  1\n</Callout>\n\n<Cards>\n  <Card title="1" href="1">1</Card>\n</Cards>\n\n<Tabs items={["1", ""]}>\n  <Tab>1</Tab>\n  <Tab>1</Tab>\n</Tabs>\n\n<Note>\n  1\n</Note>\n\n{1}\n\n<Unknown />\n\n> [!NOTE]\n> 1\n\n${fence}drawio\n1\n${fence}\n`,
  });
  for (const element of host.querySelectorAll('.ink-source-block-label,.ink-component-settings,.ink-code-header button')) await choose(element);

  // Toolbars, menus, and popovers.
  for (const name of [labels.list, labels.insertBlock, labels.moreTools, labels.insertImage]) await choose(named(name));
  await click(named(labels.cancel));
  await click(named(labels.moreTools));
  const editor = editorOf(host);
  let start = 0; editor.state.doc.descendants((node, position) => { if (node.text === '1234 5678') start = position; });
  await act(async () => { editor.view.focus(); editor.commands.setTextSelection({ from: start, to: start + 4 }); });
  for (let step = 0; step < 4; step++) await wait();
  look();
  await choose(document.querySelector('.ink-text-style'));
  await click(document.querySelector('.ink-text-style'));
  await choose(document.querySelector('.ink-toolbar-block-grip'));
  await choose(named(labels.link));
  await show({ drawio: 'https://drawio.test/0' });
  await typeAt(editorOf(host), 1, '/'); look();
  await click(button(document.querySelector('.ink-slash-menu')!, labels.checklist)); look();
  await show({}); await typeAt(editorOf(host), 1, '/'); await choose(button(document.querySelector('.ink-slash-menu')!, labels.codeBlock));

  // Source, and pages that cannot be shown. Only the parser's own message is in English.
  await show({ defaultValue: '1\n' }); await click(named(labels.moreTools)); await choose(button(host, labels.mdxSource));
  const broken = '<Callout>1\n';
  try { defaultEngine.parse(broken); } catch (error) { names.push((error as Error).message); }
  await show({ defaultValue: broken });
  await unmount();
  ({ host, unmount } = await render(<DocumentEditor document={{ path: '1.mdx', source: broken, mode: 'source' }} engine={defaultEngine} active labels={labels} handleVisibility={{ hover: false, options: false, focused: false }} onChange={() => {}} onMode={() => {}}/>));
  look();

  // Error boundary fallback and recovery.
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  let shouldThrow = true;
  function Flaky() { if (shouldThrow) throw new Error('1'); return <p>1</p>; }
  await unmount();
  ({ host, unmount } = await render(<ErrorBoundary theme="dark" labels={labels}><Flaky/></ErrorBoundary>));
  look();
  shouldThrow = false;
  await click(button(host, labels.reloadEditor));
  expect(host.querySelector('p')?.textContent).toBe('1');
  consoleError.mockRestore();

  // Saving.
  let settle: (error?: Error) => void = () => {};
  await show({ defaultValue: '1\n', onSave: () => new Promise<void>((done, fail) => { settle = error => error ? fail(error) : done(); }) });
  await typeAt(editorOf(host), 1, '2'); look();
  await wait(100); look();
  await act(async () => settle(new Error('404'))); look();

  // Images that upload, and those that do not arrive: the upload fails, returns no path, or loses its place in the page.
  const uploads: Array<{ done: (path: string) => void; fail: (error: Error) => void }> = [];
  const pasteImage = async () => {
    const clipboardData = { files: [new File(['1'], '1.png', { type: 'image/png' })], getData: () => '' };
    await act(async () => { editorOf(host).view.dom.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData })); });
    await wait(); look();
  };
  const finish = async (upload: () => void) => { await act(async () => upload()); await wait(); look(); };
  await show({ defaultValue: '1\n', uploadImage: () => new Promise<string>((done, fail) => { uploads.push({ done, fail }); }) });
  await pasteImage(); await finish(() => uploads[0].fail(new Error('404')));
  await pasteImage(); await finish(() => uploads[1].done(''));
  await pasteImage(); await act(async () => { editorOf(host).chain().selectAll().deleteSelection().run(); }); await finish(() => uploads[2].done('1.png'));
  await pasteImage(); await finish(() => uploads[3].done('1.png'));
  expect(host.querySelector('.ink-prose img')).not.toBeNull();
  // A site that draws the picture of a diagram itself says why there is none with the label that the error names.
  const failed = await drawDiagram(' ').then(() => undefined, (error: unknown) => error);
  expect(failed).toBeInstanceOf(DrawingError);
  check(labels[(failed as DrawingError).reason]);

  // Files.
  let disk: string | null = '1\n', changed = () => {};
  const answer = (status: number, value: object) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal('EventSource', class { onmessage?: (event: object) => void; constructor() { changed = () => this.onmessage?.({ data: '{"path":"*"}' }); } close() {} });
  vi.stubGlobal('fetch', async (_: string, { method }: RequestInit) => method === 'PUT' ? answer(409, { content: disk }) : disk === null ? answer(404, {}) : answer(200, { content: disk }));
  await show({ sync: { path: '1.mdx' } });
  await typeAt(editorOf(host), 1, '2'); disk = '3\n'; await wait(100); look();
  disk = null; await act(async () => changed()); await wait(); look();
  await show({ sync: { path: '2.mdx' } });
  vi.stubGlobal('fetch', async () => new Response('<html>'));
  await show({ sync: { path: '3.mdx' } });
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  await show({ sync: { path: '4.mdx' } });

  // Diagrams, with a draw.io that may not start, not answer, or not understand.
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  for (const mode of ['draws', 'cannot read', 'does not answer', 'does not start']) {
    const start = () => act(async () => {
      for (const { contentWindow } of mode === 'does not start' ? [] : document.querySelectorAll('iframe')) {
        const source = contentWindow!, reply = (message: object) => window.dispatchEvent(new MessageEvent('message', { source, data: JSON.stringify(message) }));
        source.postMessage = ((data: string) => {
          const message = JSON.parse(data), picture = 'data:image/svg+xml;base64,' + btoa(`<svg width="${mode === 'draws' ? 300 : 1}px"/>`);
          if (message.action === 'export' && mode !== 'does not answer') setTimeout(() => reply({ event: 'export', message, xml: '1', data: picture }));
        }) as typeof source.postMessage;
        reply({ event: 'init' });
      }
    });
    const drawings = ['<mxGraphModel><root><mxCell value="1"/></root></mxGraphModel>', '<mxGraphModel/>', ''];
    await show({ drawio: 'https://drawio.test/' + mode, defaultValue: '1\n' + drawings.map(drawing => `\n${fence}drawio\n${drawing}\n${fence}\n`).join('') });
    await start(); await pass(31_000); look();
    await act(async () => host.querySelector('.ink-diagram')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))); look();
    await start(); await pass(31_000); look();
  }

  expect([...strays]).toEqual([]);
  expect(Object.keys(labelsEs).filter(name => !used.has(name))).toEqual([]);
}, 30_000);
