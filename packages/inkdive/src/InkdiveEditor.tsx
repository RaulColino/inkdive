import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { DRAWIO_SITE } from './drawio/protocol';
import { DocumentEditor } from './editor/DocumentEditor';
import { resolveHandleVisibility } from './editor/handles';
import type { HandleVisibility } from './editor/handles';
import type { Theme } from './editor/layer';
import { createEngine, defaultEngine } from './engine';
import type { ComponentSpec } from './engine';
import { Session } from './session';
import type { SaveStatus, Store } from './session';
import { fileStore, syncImage } from './sync/client';
import type { SyncOptions } from './sync/client';

export interface InkdiveEditorProps {
  /** MDX to start with. Later changes to this prop are ignored. */
  defaultValue?: string;
  /** MDX to show. When it changes to something other than the last `onChange`, the page is replaced. */
  value?: string;
  /** Called with the full MDX after every edit. */
  onChange?: (source: string) => void;
  /** Called after a pause in typing, and on ⌘S or Ctrl+S. Return a promise to show progress, and reject it to show an error. */
  onSave?: (source: string) => void | Promise<void>;
  /** Edit a file through the dev server. Needs the plugin from `inkdive/vite`. */
  sync?: SyncOptions;
  /** Milliseconds without typing before saving. Default: 700. */
  saveDelay?: number;
  /** Your own components. Keep the array outside your component; it is read once. */
  components?: ComponentSpec[];
  /** Turns the image paths in your MDX into addresses the browser can load. */
  resolveImage?: (src: string) => string | Promise<string>;
  /**
   * Stores an image and resolves to the path to write in the MDX. With it, the toolbar asks for files instead of an address, and images that
   * are pasted or dropped are uploaded too. A placeholder keeps the place of each image until its path arrives. Reject to show an error.
   */
  uploadImage?: (file: File) => Promise<string>;
  /** Called with the number of images that are still uploading, whenever it changes. `onChange` has the new MDX before an image is counted as done. */
  onUploadsChange?: (pending: number) => void;
  /**
   * Shows ```drawio code blocks as diagrams and lets people edit them. `true` uses draw.io's own site, embed.diagrams.net.
   * To use a copy that you host, give its address.
   */
  drawio?: boolean | string;
  /** Default: `auto`, which follows the system. */
  theme?: Theme;
  /** Where the handle for moving blocks appears. */
  handles?: Partial<HandleVisibility>;
  className?: string;
  style?: CSSProperties;
}
const labels: Record<SaveStatus, string> = { loading: 'Loading', saved: 'Saved', modified: 'Unsaved', saving: 'Saving', conflict: 'Conflict', missing: 'Deleted', error: 'Not saved' };

function LoadedEditor({ defaultValue = '', value, onChange, onSave, sync, saveDelay, components, resolveImage, uploadImage, onUploadsChange, drawio, theme = 'auto', handles }: InkdiveEditorProps) {
  const latest = useRef({ onChange, onSave });
  latest.current = { onChange, onSave };
  const [engine] = useState(() => components?.length ? createEngine(components) : defaultEngine);
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const path = sync?.path, url = sync?.url, saves = !!sync || !!onSave;
  const session = useMemo(() => {
    const store: Store = path !== undefined ? fileStore({ path, url }) : { write: source => latest.current.onSave?.(source) };
    return new Session(store, path !== undefined ? undefined : value ?? defaultValue, saveDelay);
  }, [path, url]);
  const { source, status, error } = useSyncExternalStore(session.subscribe, () => session.state);
  const emitted = useRef(source);

  useEffect(() => {
    session.start();
    // The browser asks before leaving a page with unsaved text.
    const leaving = (event: BeforeUnloadEvent) => {
      if (!saves || ['saved', 'loading'].includes(session.state.status)) return;
      void session.save();
      event.preventDefault();
    };
    window.addEventListener('beforeunload', leaving);
    return () => { window.removeEventListener('beforeunload', leaving); session.stop(); };
  }, [session, saves]);
  useEffect(() => {
    if (value === undefined || path !== undefined || value === emitted.current) return;
    emitted.current = value;
    session.reset(value);
  }, [value, path, session]);

  const change = (next: string) => {
    // The editor also reports changes that do not affect the text, such as an empty last line.
    if (next === session.state.source) return;
    emitted.current = next;
    session.edit(next);
    latest.current.onChange?.(next);
  };
  const loadImage = useCallback((src: string) => resolveImage ? resolveImage(src) : path !== undefined ? syncImage({ path, url })(src) : src, [resolveImage, path, url]);
  if (status === 'loading' || (status === 'error' && !source && sync)) {
    return <div className="inkdive ink-embedded" data-theme={theme}><div className="ink-loading" role="status">{error || 'Loading'}</div></div>;
  }
  const problem = ['conflict', 'missing', 'error'].includes(status);
  return <div onKeyDown={event => {
    if (!saves || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    void session.save();
  }}>
    {problem && <div className="inkdive" data-theme={theme}><div className="ink-notice" role="alert">
      <span>{status === 'conflict' ? 'This file was changed by something else. Your edits are still here.' : status === 'missing' ? source ? 'This file was deleted or moved. Its text is still here.' : 'This file does not exist.' : 'Not saved. ' + error}</span>
      {status === 'conflict' && <><button type="button" onClick={() => session.useDisk()}>Use the other version</button><button type="button" onClick={() => void session.keepMine()}>Keep my edits</button></>}
      {status === 'missing' && <button type="button" onClick={() => void session.keepMine()}>{source ? 'Save it again' : 'Create it'}</button>}
      {status === 'error' && <button type="button" onClick={() => void session.save()}>Try again</button>}
    </div></div>}
    <DocumentEditor key={path} document={{ path: path ?? 'page.mdx', source, mode }} engine={engine} active embedded theme={theme}
      handleVisibility={resolveHandleVisibility(handles)} loadImage={loadImage} uploadImage={uploadImage} onUploadsChange={onUploadsChange} drawio={drawio === true ? DRAWIO_SITE : drawio || undefined} onChange={change} onMode={setMode}
      status={saves && <span className={'ink-status' + (problem ? ' ink-problem' : '')} role="status">{labels[status]}</span>}/>
  </div>;
}

/** A visual editor for MDX. Import `inkdive/styles.css` once in your site. */
export function InkdiveEditor(props: InkdiveEditorProps) {
  const { className, style, theme = 'auto', ...rest } = props;
  // The editor needs a browser, so the server renders a placeholder of the same height.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <div className={className} style={style}>
    {ready ? <LoadedEditor {...rest} theme={theme}/> : <div className="inkdive ink-embedded" data-theme={theme}><div className="ink-loading">Loading</div></div>}
  </div>;
}
