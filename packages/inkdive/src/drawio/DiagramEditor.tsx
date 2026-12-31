import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Layer } from '../editor/layer';
import type { Theme } from '../editor/layer';
import { ViewContext } from '../editor/view-context';
import { frameAddress, listen, send, SANDBOX } from './protocol';
import { cleanXml } from './xml';

/** draw.io waits 400 ms before it applies moves made with the arrow keys. */
const SETTLE = 450;

/** draw.io in a dialog. Every change goes to the page at once, so closing the window loses nothing. */
export function DiagramEditor({ address, dark, theme, value, onChange, onClose }: { address: string; dark: boolean; theme: Theme; value: string; onChange: (xml: string) => void; onClose: () => void }) {
  const { labels } = useContext(ViewContext);
  const dialog = useRef<HTMLDialogElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'closing'>('loading');
  const [src] = useState(() => frameAddress(address, dark));
  const latest = useRef({ onChange, onClose });
  latest.current = { onChange, onClose };
  // The page's text, and the same diagram as draw.io writes it. Opening a diagram must not rewrite its text.
  const text = useRef(value), drawn = useRef<string>(undefined), saved = useRef<() => void>(undefined), started = useRef(false);

  const open = () => { drawn.current = undefined; send(frame.current!, { action: 'load', xml: text.current, autosave: 1 }); send(frame.current!, { action: 'export', format: 'xml', id: 'opened' }); };
  useLayoutEffect(() => { const element = dialog.current!; element.showModal(); return () => element.close(); }, []);
  useEffect(() => {
    const timer = setTimeout(() => setState(now => now === 'loading' ? 'failed' : now), 30_000);
    const stop = listen(frame.current!, ({ event, xml, message }) => {
      if (event === 'init') { started.current = true; open(); }
      if (event === 'export' && message?.id === 'opened' && xml) { drawn.current = cleanXml(xml); setState('ready'); frame.current?.focus(); }
      if ((event === 'autosave' || event === 'save') && xml && drawn.current !== undefined) {
        const next = cleanXml(xml);
        if (next !== drawn.current) { drawn.current = text.current = next; latest.current.onChange(next); }
      }
      if (event === 'save') saved.current?.();
      if (event === 'exit') latest.current.onClose();
    });
    return () => { clearTimeout(timer); stop(); };
  }, []);
  useEffect(() => {
    // The file changed outside while the diagram was open.
    if (value === text.current) return;
    text.current = value;
    if (started.current) open();
  }, [value]);

  const finish = () => {
    if (state === 'closing') return;
    if (state !== 'ready') { onClose(); return; }
    setState('closing');
    const answered = new Promise<void>(done => { saved.current = done; });
    // Saving also ends the label that is being typed.
    send(frame.current!, { action: 'invokeAction', actionName: 'save' });
    const pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
    void Promise.all([pause(SETTLE), Promise.race([answered, pause(1500)])]).then(() => latest.current.onClose());
  };
  return <Layer theme={theme}><dialog ref={dialog} className={'ink-diagram-dialog' + (state === 'closing' ? ' ink-closing' : '')} aria-label={labels.editDiagram} onCancel={event => { event.preventDefault(); finish(); }}>
    {/* In the Mac app, this moves the window. It has no effect in a website. */}
    <header data-tauri-drag-region="deep"><strong>{labels.editDiagram}</strong><span>{labels.editDiagramHint}</span><button type="button" className="ink-primary-button" onClick={finish}>{labels.done}</button></header>
    <div className="ink-diagram-frame">
      <iframe ref={frame} src={src} sandbox={SANDBOX} title="draw.io"/>
      {(state === 'loading' || state === 'failed') && <div className="ink-diagram-wait" role="status">{state === 'loading' ? labels.openingDrawio : labels.drawioUnreachable(new URL(src).host)}</div>}
    </div>
  </dialog></Layer>;
}
