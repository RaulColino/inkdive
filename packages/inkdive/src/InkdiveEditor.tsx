import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { DRAWIO_SITE } from './drawio/protocol';
import { DocumentEditor } from './editor/DocumentEditor';
import { ErrorBoundary } from './ErrorBoundary';
import { resolveHandleVisibility } from './editor/handles';
import type { HandleVisibility } from './editor/handles';
import type { Theme } from './editor/layer';
import { createEngine, defaultEngine } from './engine';
import type { ComponentSpec } from './engine';
import { resolveLabels } from './labels';
import type { EditorLabels } from './labels';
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
  /** Texts in another language, such as `labelsEs`. Those you leave out are in English. */
  labels?: Partial<EditorLabels>;
  className?: string;
  style?: CSSProperties;
}
const statusText = (labels: EditorLabels): Record<SaveStatus, string> => ({ loading: labels.loading, saved: labels.saved, modified: labels.unsaved, saving: labels.saving, conflict: labels.conflict, missing: labels.deleted, error: labels.notSaved });

function LoadedEditor({ defaultValue = '', value, onChange, onSave, sync, saveDelay, components, resolveImage, uploadImage, onUploadsChange, drawio, theme = 'auto', handles, labels }: InkdiveEditorProps & { labels: EditorLabels }) {
  const latest = useRef({ onChange, onSave, onUploadsChange, labels });
  latest.current = { onChange, onSave, onUploadsChange, labels };
  const pendingUploads = useRef(0);
  const uploadsChanged = useCallback((pending: number) => {
    pendingUploads.current = pending;
    latest.current.onUploadsChange?.(pending);
  }, []);
  const [engine] = useState(() => components?.length ? createEngine(components) : defaultEngine);
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const path = sync?.path, url = sync?.url, saves = !!sync || !!onSave;
  const session = useMemo(() => {
    const store: Store = path !== undefined ? fileStore({ path, url }, () => latest.current.labels.syncUnavailable) : { write: source => latest.current.onSave?.(source) };
    return new Session(store, path !== undefined ? undefined : value ?? defaultValue, saveDelay);
  }, [path, url]);
  const { source, status, error } = useSyncExternalStore(session.subscribe, () => session.state);
  const emitted = useRef(source);

  useEffect(() => {
    session.start();
    // The browser asks before leaving a page with unsaved text or in-flight uploads.
    const leaving = (event: BeforeUnloadEvent) => {
      const hasUnsaved = saves && !['saved', 'loading'].includes(session.state.status);
      if (hasUnsaved) void session.save();
      if (hasUnsaved || pendingUploads.current > 0) event.preventDefault();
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
    return <div className="inkdive ink-embedded" data-theme={theme}><div className="ink-loading" role="status">{error || labels.loading}</div></div>;
  }
  const problem = ['conflict', 'missing', 'error'].includes(status);
  return <div onKeyDown={event => {
    if (!saves || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    void session.save();
  }}>
    {problem && <div className="inkdive" data-theme={theme}><div className="ink-notice" role="alert">
      <span>{status === 'conflict' ? labels.changedElsewhere : status === 'missing' ? source ? labels.fileDeleted : labels.fileMissing : labels.saveFailed(error!)}</span>
      {status === 'conflict' && <><button type="button" onClick={() => session.useDisk()}>{labels.useOtherVersion}</button><button type="button" onClick={() => void session.keepMine()}>{labels.keepMyEdits}</button></>}
      {status === 'missing' && <button type="button" onClick={() => void session.keepMine()}>{source ? labels.saveAgain : labels.createFile}</button>}
      {status === 'error' && <button type="button" onClick={() => void session.save()}>{labels.tryAgain}</button>}
    </div></div>}
    <DocumentEditor key={path} document={{ path: path ?? labels.fileName + '.mdx', source, mode }} engine={engine} active embedded theme={theme} labels={labels}
      handleVisibility={resolveHandleVisibility(handles)} loadImage={loadImage} uploadImage={uploadImage} onUploadsChange={uploadsChanged} drawio={drawio === true ? DRAWIO_SITE : drawio || undefined} onChange={change} onMode={setMode}
      status={saves && <span className={'ink-status' + (problem ? ' ink-problem' : '')} role="status">{statusText(labels)[status]}</span>}/>
  </div>;
}

/** A visual editor for MDX. Import `inkdive/styles.css` once in your site. */
export function InkdiveEditor(props: InkdiveEditorProps) {
  const { className, style, theme = 'auto', labels: given, ...rest } = props, labels = useMemo(() => resolveLabels(given), [given]);
  // The editor needs a browser, so the server renders a placeholder of the same height.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <div className={className} style={style}>
    {ready ? <ErrorBoundary theme={theme} labels={labels}><LoadedEditor {...rest} theme={theme} labels={labels}/></ErrorBoundary> : <div className="inkdive ink-embedded" data-theme={theme}><div className="ink-loading">{labels.loading}</div></div>}
  </div>;
}
