import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { AlertCircle, ArrowUpRight, BookOpen, Check, ChevronDown, Code2, Download, Ellipsis, FilePlus2, FileText, FolderOpen, FolderPlus, LoaderCircle, MoreHorizontal, Move, PanelLeft, Pencil, Plus, RotateCcw, Search, Settings2, Trash2, X } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { DocumentEditor, defaultEngine } from 'inkdive/app';
import { DocumentBanner } from './components/DocumentBanner';
import { EditorSettings } from './components/EditorSettings';
import { FileDialog } from './components/FileDialog';
import { FileTree, draggedPath } from './components/FileTree';
import { FinderIcon } from './components/FinderIcon';
import { IconButton } from './components/IconButton';
import { Mark } from './components/Mark';
import { SearchDialog } from './components/SearchDialog';
import { SidebarResizer, useSidebarSize } from './components/SidebarResizer';
import { bridge, drawio, flatten, native } from './lib/bridge';
import { isPage, unsaved } from './lib/documents';
import { draftPaths, writeStored } from './lib/drafts';
import { message } from './lib/errors';
import { HANDLE_SETTINGS_KEY, readHandleVisibility, toggleHandleVisibility } from './lib/handle-settings';
import { createPdf, pdfFilename } from './lib/pdf';
import { basename, normalize, parent } from './lib/references';
import { titleFromSource } from './lib/title';
import { useDocuments } from './lib/use-documents';
import { useDialogFocus } from './lib/use-dialog-focus';
import { useFileDialog } from './lib/use-file-dialog';
import { useUpdater } from './lib/use-updater';
import type { HandleVisibility } from 'inkdive/app';
import type { DocumentTab, Entry, Workspace } from './types';

interface Toast { text: string; action?: () => void; actionLabel?: string }
const statusText = { saved: 'Saved', modified: 'Unsaved', saving: 'Saving', conflict: 'Conflict', error: 'Save failed', missing: 'Deleted on disk' };
// Control combinations such as Control-N and Control-K are text editing keys on a Mac.
const commandKey = (event: KeyboardEvent) => /Mac|iP/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
const tabTitle = ({ path, source }: DocumentTab) => titleFromSource(source, basename(path));
const compactQuery = '(max-width: 820px)';

/** Image paths are relative to the page, or to the project when they start with a slash. */
async function loadImage(page: string, src: string) {
  let decoded = src;
  try { decoded = decodeURIComponent(src); } catch { /* Use the path as written. */ }
  const path = normalize((decoded.startsWith('/') ? '' : parent(page) + '/') + decoded);
  if (!path) throw new Error('Image not found.');
  // Next.js serves files in public/ from the site root.
  return bridge.image(path).catch(error => { if (src.startsWith('/')) return bridge.image('public/' + path); throw error; });
}
function Pane({ tab, active, handleVisibility, onChange, onMode }: {
  tab: DocumentTab;
  active: boolean;
  handleVisibility: HandleVisibility;
  onChange: (source: string) => void;
  onMode: (mode: DocumentTab['mode']) => void;
}) {
  const { path } = tab, load = useCallback((src: string) => loadImage(path, src), [path]);
  return <div className="document-pane" hidden={!active}>
    <DocumentEditor document={tab} engine={defaultEngine} active={active} theme="dark" handleVisibility={handleVisibility} loadImage={load} drawio={drawio} onChange={onChange} onMode={onMode}/>
  </div>;
}
function SaveStatus({ status }: { status: DocumentTab['status'] }) {
  const icon = status === 'saving' ? <LoaderCircle className="spin" size={12}/>
    : status === 'saved' ? <Check size={12}/>
    : status === 'modified' ? <span className="unsaved-dot"/>
    : <AlertCircle size={12}/>;
  return <span className={'save-status ' + (status === 'missing' ? 'conflict' : status)}>{icon}{statusText[status]}</span>;
}

/** The workspace: which folder is open, and everything around the pages. */
export default function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null), root = useRef('');
  const [compact, setCompact] = useState(() => window.matchMedia?.(compactQuery).matches ?? false);
  const [sidebar, setSidebar] = useState(() => !(window.matchMedia?.(compactQuery).matches ?? false)), [search, setSearch] = useState(false);
  const sidebarElement = useRef<HTMLElement>(null), sidebarToggle = useRef<HTMLButtonElement>(null);
  const sidebarSize = useSidebarSize();
  const [context, setContext] = useState<{ entry: Entry; x: number; y: number } | null>(null), [modeMenu, setModeMenu] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null), toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [closeWarning, setCloseWarning] = useState(false);
  const closeDialog = useDialogFocus<HTMLDivElement>(closeWarning);
  const [handleVisibility, setHandleVisibility] = useState(readHandleVisibility);
  const [settingsOpen, setSettingsOpen] = useState(false), settingsReturnFocus = useRef<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false), exportingRef = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    const query = window.matchMedia?.(compactQuery);
    if (!query) return;
    const change = () => { setCompact(query.matches); setSidebar(!query.matches); };
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (compact && sidebar) sidebarElement.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [compact, sidebar]);
  const closeSidebar = () => {
    setSidebar(false);
    requestAnimationFrame(() => sidebarToggle.current?.focus());
  };
  const dismissMobileSidebar = () => { if (compact) setSidebar(false); };

  const notify = useCallback((text: string, action?: () => void, actionLabel?: string, sticky = false) => {
    setToast({ text, action, actionLabel });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = sticky ? null : setTimeout(() => setToast(null), 7000);
  }, []);
  const closeMenus = () => { setContext(null); setModeMenu(false); };
  const openSettings = () => {
    settingsReturnFocus.current = compact ? sidebarToggle.current : document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeMenus();
    dismissMobileSidebar();
    setSettingsOpen(true);
  };
  const closeSettings = () => {
    setSettingsOpen(false);
    requestAnimationFrame(() => settingsReturnFocus.current?.isConnected && settingsReturnFocus.current.focus());
  };
  useEffect(() => {
    if (!writeStored(HANDLE_SETTINGS_KEY, handleVisibility)) notify('Your handle settings could not be saved. They will apply for this session.');
  }, [handleVisibility, notify]);

  const entries = workspace?.entries || [], all = flatten(entries);
  const refresh = async () => { const entries = await bridge.list(); setWorkspace(current => current ? { ...current, entries } : current); };
  const documents = useDocuments({ root, busy, refresh, notify }), { tabs, active, current } = documents;
  const openFile = async (path: string) => {
    if (!await documents.open(path)) return;
    setSearch(false);
    if (compact && sidebar) closeSidebar();
  };
  const files = useFileDialog({ root, busy, entries, documents, openFile, refresh, notify });
  const updater = useUpdater({ saveAll: documents.saveAll, notify });
  const hasUpdate = updater.state.status === 'available' || updater.state.status === 'ready';
  const startCreate = (directory = false, folder = '') => { setContext(null); dismissMobileSidebar(); files.startCreate(directory, folder); };
  const startMove = (path: string, folder?: string) => { setContext(null); dismissMobileSidebar(); files.startMove(path, folder); };
  const openSearch = () => { dismissMobileSidebar(); setSearch(true); };

  const loadWorkspace = async (next: Workspace, remember = true) => {
    root.current = next.root;
    if (remember) try { localStorage.setItem('inkdive.projectRoot', next.root); } catch { /* The folder can be chosen again. */ }
    setWorkspace(next);
    documents.reset();
    const recovered = draftPaths(next.root);
    for (const path of recovered) await openFile(path);
    const found = flatten(next.entries), first = found.find(entry => entry.path === 'index.mdx') || found.find(entry => !entry.directory && isPage(entry.path));
    if (!recovered.length && first) await openFile(first.path);
    if (next.recovered) notify('Recovered an interrupted file operation. Your original files were restored.');
  };
  const chooseFolder = async () => {
    if (!await documents.saveAll()) { notify('Resolve pending save conflicts before switching folders.'); return; }
    try { const next = await bridge.pickFolder(); if (next) await loadWorkspace(next); } catch (error) { notify(message(error)); }
  };
  const openLast = async (mounted: () => boolean) => {
    const { workspace: last, unavailable } = await bridge.openLast();
    if (!mounted()) return;
    await loadWorkspace(last, !unavailable);
    if (!unavailable) return;
    const retry = () => {
      setToast(null);
      void bridge.openRoot(unavailable.root).then(next => loadWorkspace(next))
        .catch(error => notify('Still could not open ' + basename(unavailable.root) + '. ' + message(error), retry, 'Try again', true));
    };
    notify('Could not open ' + unavailable.root + '. ' + message(unavailable.reason) + ' Showing the samples instead.', retry, 'Try again', true);
  };
  useEffect(() => {
    let mounted = true, timer: ReturnType<typeof setTimeout>, unlisten = () => {};
    openLast(() => mounted).catch(error => notify(message(error)));
    const changed = () => { clearTimeout(timer); timer = setTimeout(() => void documents.reconcile().catch(error => notify(message(error))), 220); };
    bridge.watch(changed).then(stop => { if (mounted) unlisten = stop; else stop(); });
    return () => { mounted = false; clearTimeout(timer); unlisten(); };
  }, []);

  useEffect(() => {
    const shortcuts: Record<string, (event: KeyboardEvent) => void> = {
      ',': openSettings,
      s: () => void documents.saveAll(),
      k: () => { dismissMobileSidebar(); setSearch(open => !open); },
      n: event => startCreate(event.shiftKey),
      '\\': () => setSidebar(open => !open),
    };
    const key = (event: KeyboardEvent) => {
      const run = commandKey(event) && shortcuts[event.key.toLowerCase()];
      if (run) { event.preventDefault(); run(event); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [compact]);
  useEffect(() => {
    const press = (event: MouseEvent) => { if (!(event.target as HTMLElement).closest('.context-menu,.mode-anchor')) closeMenus(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (settingsOpen) { closeSettings(); return; }
      if (compact && sidebar && !search && !files.action && !context && !modeMenu) closeSidebar();
      setSearch(false);
      closeMenus();
      files.close();
    };
    window.addEventListener('mousedown', press);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('mousedown', press); window.removeEventListener('keydown', escape); };
  }, [settingsOpen, compact, sidebar, search, files.action, context, modeMenu]);
  useEffect(() => {
    if (!native) return;
    let mounted = true, unlisten = () => {};
    getCurrentWindow().onCloseRequested(async event => {
      event.preventDefault();
      if (await documents.saveAll(true)) await getCurrentWindow().destroy(); else setCloseWarning(true);
    }).then(stop => { if (mounted) unlisten = stop; else stop(); });
    return () => { mounted = false; unlisten(); };
  }, []);
  useEffect(() => {
    if (native) void getCurrentWindow().setTitle((current ? tabTitle(current) + ' — ' : '') + 'Inkdive');
  }, [active, current?.source]);

  const downloadPdf = async (path: string) => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    closeMenus();
    try {
      const source = documents.find(path)?.source ?? (await bridge.read(path)).content;
      const pdf = await createPdf({ title: titleFromSource(source, basename(path)), source, loadImage: src => loadImage(path, src), drawio });
      if (await bridge.downloadPdf(pdfFilename(path), pdf)) notify(native ? 'PDF saved.' : 'PDF downloaded.');
    } catch (error) { notify('Could not download PDF. ' + message(error)); }
    finally { exportingRef.current = false; setExporting(false); }
  };
  const showInFinder = async (path: string) => {
    closeMenus();
    try { await bridge.showInFinder(path); }
    catch (error) { notify('Could not show in Finder. ' + message(error)); }
  };
  const setMode = (mode: DocumentTab['mode']) => { if (current) documents.setMode(current.path, mode); setModeMenu(false); };

  const sidebarPanel = <aside className="sidebar" id="workspace-sidebar" ref={sidebarElement} inert={!sidebar}
    role={compact ? 'dialog' : undefined} aria-modal={compact && sidebar ? true : undefined} aria-label="Workspace navigation"
    onKeyDown={event => {
      if (!compact || event.key !== 'Tab') return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
    <div className="brand" data-tauri-drag-region="deep"><Mark size={20}/><span>Inkdive</span>
      {compact && <IconButton label="Close sidebar" onClick={closeSidebar}><X size={20}/></IconButton>}
    </div>
    <nav className="workspace-actions">
      <button onClick={() => startCreate()}><Plus size={19}/>New page<span className="shortcut">⌘ N</span></button>
      <button onClick={openSearch}><Search size={18}/>Search<span className="shortcut">⌘ K</span></button>
      <button onClick={() => void chooseFolder()}><FolderOpen size={18}/>Open folder</button>
    </nav>
    <div className="tree-heading">
      <span title={workspace?.name}>{workspace?.name || 'Your workspace'}</span>
      <div>
        <IconButton label="New folder" onClick={() => startCreate(true)}><FolderPlus size={14}/></IconButton>
        <IconButton label="New page" onClick={() => startCreate()}><Plus size={16}/></IconButton>
      </div>
    </div>
    <div className="file-tree"
      onDragOver={event => { if (event.target === event.currentTarget) event.preventDefault(); }}
      onDrop={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        const from = draggedPath(event);
        if (from) startMove(from, '');
      }}>
      <FileTree entries={entries} active={active} onOpen={path => void openFile(path)} onDrop={startMove}
        onMenu={(entry, x, y) => setContext({ entry, x: Math.min(x, window.innerWidth - 220), y: Math.min(y, window.innerHeight - 260) })}/>
      {!entries.length && <p className="sidebar-empty">Open a folder to find your pages.</p>}
    </div>
    <footer className="sidebar-footer">
      <div className="workspace-avatar"><BookOpen size={16}/></div>
      <div><strong>{workspace?.name || 'Your workspace'}</strong></div>
      <IconButton label="Editor settings" onClick={openSettings}>
        <span className="settings-icon-wrap"><Settings2 size={16}/>{hasUpdate && <span className="update-badge" aria-hidden="true"/>}</span>
      </IconButton>
      <IconButton label="Workspace options" onClick={() => setContext({ entry: { path: '', name: 'Workspace', directory: true }, x: 16, y: window.innerHeight - 214 })}><MoreHorizontal size={17}/></IconButton>
    </footer>
    {compact && sidebar && context && contextMenu(context)}
    {!compact && sidebar && <SidebarResizer {...sidebarSize}/>}
  </aside>;

  const tabStrip = <div className="tab-strip" data-tauri-drag-region="deep">
    {!sidebar && !compact && <IconButton label="Show sidebar" onClick={() => setSidebar(true)}><PanelLeft size={17}/></IconButton>}
    <div className="document-tabs" role="tablist" aria-label="Open documents">
      {tabs.map(tab => <div key={tab.path} className={'document-tab' + (active === tab.path ? ' active' : '')}>
        <button role="tab" aria-selected={active === tab.path} onClick={() => documents.setActive(tab.path)}>
          <FileText size={14}/><span>{isPage(tab.path) ? tabTitle(tab) : basename(tab.path)}</span>{unsaved(tab) && <span className="unsaved-dot"/>}
        </button>
        <button className="close-tab" aria-label={'Close ' + basename(tab.path)} onClick={() => void documents.close(tab.path)}><X size={12}/></button>
      </div>)}
    </div>
    <IconButton label="New document" onClick={() => startCreate()}><Plus size={18}/></IconButton>
    <div className="titlebar-space"/>
  </div>;

  const pageControls = current && <>
    <div className="mode-anchor">
      <button className="mode-button" aria-label="Editing mode" title={current.mode === 'visual' ? 'Visual editing' : 'MDX source'} aria-expanded={modeMenu} onClick={() => setModeMenu(!modeMenu)}>
        {current.mode === 'visual' ? <Pencil size={15}/> : <Code2 size={16}/>}<span>{current.mode === 'visual' ? 'Editing' : 'MDX source'}</span><ChevronDown size={12}/>
      </button>
      {modeMenu && <div className="context-menu mode-menu">
        <button disabled={!isPage(current.path)} onClick={() => setMode('visual')}><Pencil size={15}/>Visual editing{current.mode === 'visual' && <Check size={14}/>}</button>
        <button onClick={() => setMode('source')}><Code2 size={16}/>MDX source{current.mode === 'source' && <Check size={14}/>}</button>
      </div>}
    </div>
    {isPage(current.path) && <button type="button" className="download-button" title="Download PDF" aria-label="Download PDF" aria-busy={exporting} disabled={exporting} onClick={() => void downloadPdf(current.path)}>
      {exporting ? <LoaderCircle className="spin" size={14}/> : <Download size={14}/>}<span>{exporting ? 'Preparing…' : 'Download PDF'}</span>
    </button>}
    <span className="topbar-divider"/>
    <IconButton label="Page options" onClick={() => setContext({
      entry: all.find(entry => entry.path === current.path) || { path: current.path, name: basename(current.path), directory: false },
      x: window.innerWidth - 222, y: 90,
    })}><Ellipsis size={18}/></IconButton>
  </>;

  function contextMenu({ entry: { path, name, directory }, x, y }: NonNullable<typeof context>) { return <div className="context-menu" style={{ left: x, top: y }}>
    <div className="menu-heading">{name}</div>
    {directory && <>
      <button onClick={() => startCreate(false, path)}><FilePlus2 size={15}/>New page</button>
      <button onClick={() => startCreate(true, path)}><FolderPlus size={15}/>New folder</button>
    </>}
    {!directory && isPage(path) && <><button disabled={exporting} onClick={() => void downloadPdf(path)}><Download size={15}/>Download PDF</button><hr/></>}
    {path ? <>
      {native && <button onClick={() => void showInFinder(path)}><FinderIcon/>Show in Finder</button>}
      <button onClick={() => startMove(path)}><Pencil size={15}/>Rename</button>
      <button onClick={() => startMove(path)}><Move size={15}/>Move to…</button>
      <hr/>
      <button className="danger-text" onClick={() => { dismissMobileSidebar(); files.startDelete(path); setContext(null); }}><Trash2 size={15}/>Delete</button>
    </> : <>
      <button onClick={() => void chooseFolder()}><FolderOpen size={15}/>Open another folder</button>
      <button onClick={openSettings}><Settings2 size={15}/>Editor settings</button>
      {updater.supported && (
        updater.state.status === 'available'
          ? <button onClick={() => { closeMenus(); void updater.installUpdate(); }}><Download size={15}/>Update to {updater.state.version}</button>
          : updater.state.status === 'ready'
            ? <button onClick={() => { closeMenus(); void updater.restartToUpdate(); }}><RotateCcw size={15}/>Restart to update</button>
            : <button onClick={() => { openSettings(); void updater.checkForUpdates({ silent: false }); }}><Download size={15}/>Check for updates</button>
      )}
      {files.lastDeleted?.root === root.current && <button onClick={() => { setContext(null); void files.restore(files.lastDeleted!.id); }}><RotateCcw size={15}/>Restore last deletion</button>}
    </>}
  </div>; }

  return <div className={'app' + (native ? ' native' : '') + (sidebar ? '' : ' sidebar-hidden')}
    style={{ '--sidebar-width': sidebarSize.width + 'px' } as CSSProperties}>
    {compact && sidebar && <button className="sidebar-backdrop" aria-label="Close sidebar" tabIndex={-1} onClick={closeSidebar}/>}
    {sidebarPanel}
    <main className="workspace" inert={compact && sidebar}>
      {tabStrip}
      <header className="document-topbar">
        <div className="document-location">
          <button type="button" className="icon-button" ref={sidebarToggle} aria-label={sidebar ? 'Hide sidebar' : 'Show sidebar'}
            aria-expanded={sidebar} aria-controls="workspace-sidebar" onClick={() => setSidebar(!sidebar)}><PanelLeft size={17}/></button>
          {current && <><span className="path-label">{current.path}</span><SaveStatus status={current.status}/></>}
        </div>
        <div className="document-controls">{pageControls}</div>
      </header>
      {current && <DocumentBanner tab={current} documents={documents}/>}
      <div className="editor-scroll">
        {tabs.map(tab => <Pane key={tab.path} tab={tab} active={tab.path === active} handleVisibility={handleVisibility}
          onChange={source => documents.edit(tab.path, source)} onMode={mode => documents.setMode(tab.path, mode)}/>)}
        {!current && <div className="empty-workspace">
          <BookOpen size={34} strokeWidth={1}/>
          <h1>A little room to write.</h1>
          <p>Open a page from your sidebar, or start with a new one.</p>
          <button className="primary-button" onClick={() => startCreate()}><Plus size={16}/>New page</button>
          <button className="quiet-button" onClick={() => void chooseFolder()}>Open a folder <ArrowUpRight size={14}/></button>
        </div>}
      </div>
    </main>
    {context && !(compact && sidebar) && contextMenu(context)}
    {search && <SearchDialog files={all} onOpen={path => void openFile(path)} onClose={() => setSearch(false)}/>}
    {files.action && <FileDialog action={files.action} working={files.working} workspace={workspace?.name} onChange={files.change} onSubmit={files.submit} onClose={files.close}/>}
    {settingsOpen && <EditorSettings settings={handleVisibility} updater={updater} onToggle={key => setHandleVisibility(previous => toggleHandleVisibility(previous, key))} onClose={closeSettings}/>}
    {closeWarning && <div className="modal-backdrop">
      <div ref={closeDialog} className="file-dialog" role="dialog" aria-modal="true" aria-label="Unsaved edits">
        <h2>Some edits still need your attention.</h2>
        <p>Resolve save conflicts before closing. Your current drafts are also kept for recovery.</p>
        <footer>
          <button className="quiet-button" onClick={() => { if (native) void getCurrentWindow().destroy(); }}>Close and recover later</button>
          <button data-dialog-focus className="primary-button" onClick={() => setCloseWarning(false)}>Keep editing</button>
        </footer>
      </div>
    </div>}
    {toast && <div className="toast" role="status">
      <Check size={15}/><span>{toast.text}</span>{toast.action && <button onClick={toast.action}>{toast.actionLabel}</button>}
      <IconButton label="Dismiss" onClick={() => setToast(null)}><X size={13}/></IconButton>
    </div>}
  </div>;
}
