import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { BookOpen, PanelLeft, Plus, Search, FolderOpen, FileText, ChevronDown, ChevronRight, Ellipsis, X, Pencil, Code2, Check, LoaderCircle, AlertCircle, FolderPlus, FilePlus2, ArrowUpRight, Move, Trash2, RotateCcw, Folder, Command, ArrowLeft, MoreHorizontal, Settings2 } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { DocumentEditor, defaultEngine } from 'inkdive/app';
import { EditorSettings } from './components/EditorSettings';
import { Mark } from './components/Mark';
import { HANDLE_SETTINGS_KEY, readHandleVisibility, toggleHandleVisibility } from './lib/handle-settings';
import { bridge, drawio, flatten, native } from './lib/bridge';
import { basename, movedPath, normalize, parent, planMove } from './lib/references';
import { titleFromSource } from './lib/title';
import { draftPaths, readDraft, readStored, removeDraft, syncDrafts, writeStored } from './lib/drafts';
import type { HandleVisibility } from 'inkdive/app';
import type { DocumentTab, Entry, MovePlan, Workspace } from './types';

type Dialog = { kind:'create'|'folder'|'move'|'delete'; path:string; value:string; plan?:MovePlan; error?:string };
type Toast = { text:string; action?:()=>void; actionLabel?:string };
const rawMessage=(error:unknown)=>error instanceof Error?error.message:String(error);
const message=(error:unknown)=>rawMessage(error).replace(/^(?:MISSING|CONFLICT): /,'');
const isMissing=(error:unknown)=>rawMessage(error).startsWith('MISSING');
const unsaved=(tab:DocumentTab)=>tab.source!==tab.saved;
// Control combinations such as Control-N and Control-K are text editing keys on a Mac.
const commandKey=(e:KeyboardEvent)=>/Mac|iP/.test(navigator.platform)?e.metaKey:e.ctrlKey;
const editable=(path:string)=>/\.(mdx?|json|[jt]sx?|mjs|css|svg|txt|ya?ml)$/.test(path);
const mdx=(path:string)=>/\.mdx?$/.test(path);
/** Image paths are relative to the page, or to the project when they start with a slash. */
async function loadImage(page:string,src:string) {
  let decoded=src;try{decoded=decodeURIComponent(src);}catch{/* Use the path as written. */}
  const path=normalize((decoded.startsWith('/')?'':parent(page)+'/')+decoded);
  if(!path)throw new Error('Image not found.');
  // Next.js serves files in public/ from the site root.
  return bridge.image(path).catch(error=>{if(src.startsWith('/'))return bridge.image('public/'+path);throw error;});
}
function Pane({tab,active,handleVisibility,onChange,onMode}:{tab:DocumentTab;active:boolean;handleVisibility:HandleVisibility;onChange:(source:string)=>void;onMode:(mode:DocumentTab['mode'])=>void}) {
  const {path}=tab,load=useCallback((src:string)=>loadImage(path,src),[path]);
  return <div className="document-pane" hidden={!active}><DocumentEditor document={tab} engine={defaultEngine} active={active} theme="dark" handleVisibility={handleVisibility} loadImage={load} drawio={drawio} onChange={onChange} onMode={onMode}/></div>;
}
function IconButton({label,children,onClick,className=''}:{label:string;children:ReactNode;onClick:()=>void;className?:string}) {
  return <button type="button" className={'icon-button '+className} title={label} aria-label={label} onClick={onClick}>{children}</button>;
}
function Tree({entries,active,depth=0,onOpen,onMenu,onDrop}:{entries:Entry[];active:string;depth?:number;onOpen:(path:string)=>void;onMenu:(e:Entry,x:number,y:number)=>void;onDrop:(from:string,folder:string)=>void}) {
  const [closed,setClosed]=useState<Set<string>>(new Set());
  return <>{entries.map(entry=><div key={entry.path} className="tree-group">
    <div className={'tree-row'+(entry.path===active?' active':'')} style={{paddingLeft:14+depth*16}} draggable onDragStart={e=>{e.dataTransfer.setData('text/inkdive-path',entry.path);e.dataTransfer.effectAllowed='move';}} onDragOver={e=>{if(entry.directory){e.preventDefault();e.currentTarget.classList.add('drop-target');}}} onDragLeave={e=>e.currentTarget.classList.remove('drop-target')} onDrop={e=>{e.preventDefault();e.stopPropagation();e.currentTarget.classList.remove('drop-target');const from=e.dataTransfer.getData('text/inkdive-path');if(from&&entry.directory)onDrop(from,entry.path);}} onContextMenu={e=>{e.preventDefault();onMenu(entry,e.clientX,e.clientY);}}>
      <button className="tree-item" onClick={()=>entry.directory?setClosed(prev=>{const next=new Set(prev);if(next.has(entry.path))next.delete(entry.path);else next.add(entry.path);return next;}):onOpen(entry.path)} title={entry.path}>
        {entry.directory?<>{closed.has(entry.path)?<ChevronRight size={13}/>:<ChevronDown size={13}/>}<Folder size={15}/></>:<><span className="tree-indent"/><FileText size={15}/></>}
        <span>{entry.name.replace(/\.mdx?$/,'').replace(/[-_]/g,' ')}</span>
      </button>
      <button className="row-menu icon-button" aria-label={'Options for '+entry.name} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();onMenu(entry,r.right,r.bottom);}}><Ellipsis size={15}/></button>
    </div>
    {entry.directory&&!closed.has(entry.path)&&<Tree entries={entry.children||[]} active={active} depth={depth+1} onOpen={onOpen} onMenu={onMenu} onDrop={onDrop}/>}
  </div>)}</>;
}
export default function App() {
  const [workspace,setWorkspace]=useState<Workspace|null>(null),rootRef=useRef('');
  const [tabs,setTabs]=useState<DocumentTab[]>([]),tabsRef=useRef<DocumentTab[]>([]);
  const [active,setActive]=useState(''),[sidebar,setSidebar]=useState(true),[search,setSearch]=useState(false),[query,setQuery]=useState('');
  const [dialog,setDialog]=useState<Dialog|null>(null),[busy,setBusy]=useState(false),busyRef=useRef(false);
  const [context,setContext]=useState<{entry:Entry;x:number;y:number}|null>(null),[modeMenu,setModeMenu]=useState(false);
  const [toast,setToast]=useState<Toast|null>(null),toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [lastDeleted,setLastDeleted]=useState<{root:string;id:string;path:string}|null>(readStored('inkdive.lastDeleted',null));
  const [closeWarning,setCloseWarning]=useState(false);
  const [handleVisibility,setHandleVisibility]=useState(readHandleVisibility);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const settingsReturnFocus=useRef<HTMLElement|null>(null);
  const inFlight=useRef(new Map<string,Promise<boolean>>());
  const reconcileRef=useRef<()=>Promise<void>>(async()=>{});
  const flushRef=useRef<(strict?:boolean)=>Promise<boolean>>(async()=>true);
  const draftsFull=useRef(false);
  const commit=useCallback((value:DocumentTab[]|((prev:DocumentTab[])=>DocumentTab[]))=>{const next=typeof value==='function'?value(tabsRef.current):value;tabsRef.current=next;setTabs(next);},[]);
  const patch=useCallback((path:string,fn:(tab:DocumentTab)=>DocumentTab)=>commit(prev=>prev.map(t=>t.path===path?fn(t):t)),[commit]);
  const notify=useCallback((text:string,action?:()=>void,actionLabel?:string,sticky=false)=>{
    setToast({text,action,actionLabel});if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=sticky?null:setTimeout(()=>setToast(null),7000);
  },[]);
  const openSettings=()=>{
    settingsReturnFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setContext(null);setModeMenu(false);setSettingsOpen(true);
  };
  const closeSettings=()=>{
    setSettingsOpen(false);
    requestAnimationFrame(()=>settingsReturnFocus.current?.isConnected&&settingsReturnFocus.current.focus());
  };
  useEffect(()=>{
    if(!writeStored(HANDLE_SETTINGS_KEY,handleVisibility))notify('Your handle settings could not be saved. They will apply for this session.');
  },[handleVisibility,notify]);
  const refresh=async()=>{const entries=await bridge.list();setWorkspace(w=>w?{...w,entries}:w);};
  const openFile=async(path:string)=>{
    if(!editable(path)){notify('This file can be managed from the sidebar, but is not a text document.');return;}
    if(tabsRef.current.some(t=>t.path===path)){setActive(path);setSearch(false);return;}
    const root=rootRef.current,draft=readDraft(root,path);
    let disk:string|undefined;
    try{disk=(await bridge.read(path)).content;}catch(error){if(!draft||!isMissing(error)){notify(message(error));return;}}
    if(rootRef.current!==root)return;
    if(!tabsRef.current.some(t=>t.path===path)){
      const mode=mdx(path)?'visual' as const:'source' as const;
      // Keep the draft's own base text until a conflict is resolved, so a later restart still detects it.
      const tab:DocumentTab=disk===undefined?{path,mode,...draft!,status:'missing'}
        :!draft||draft.source===disk?{path,mode,source:disk,saved:disk,status:'saved'}
        :draft.saved===disk?{path,mode,...draft,status:'modified'}
        :{path,mode,...draft,status:'conflict',disk};
      commit(prev=>[...prev,tab]);
      if(tab.status!=='saved')notify('Recovered your unsaved edits to '+basename(path)+'.');
    }
    setActive(path);setSearch(false);
  };
  const loadWorkspace=async(w:Workspace,remember=true)=>{
    rootRef.current=w.root;if(remember)try{localStorage.setItem('inkdive.projectRoot',w.root);}catch{/* The folder can be chosen again. */}
    setWorkspace(w);commit([]);setActive('');
    const recovered=draftPaths(w.root);
    for(const path of recovered)await openFile(path);
    const files=flatten(w.entries),first=files.find(e=>e.path==='index.mdx')||files.find(e=>!e.directory&&mdx(e.path));
    if(!recovered.length&&first)await openFile(first.path);
    if(w.recovered)notify('Recovered an interrupted file operation. Your original files were restored.');
  };
  const saveDoc=async(path:string):Promise<boolean>=>{
    const pending=inFlight.current.get(path);if(pending){await pending;return saveDoc(path);}
    const tab=tabsRef.current.find(t=>t.path===path);
    if(!tab)return true;
    if(tab.status==='conflict')return false;
    if(!unsaved(tab))return true;
    if(tab.status==='missing')return false;
    const task=(async()=>{
      patch(path,t=>({...t,status:'saving',error:undefined}));
      try{
        await bridge.write(path,tab.source,tab.saved);
        patch(path,t=>({...t,saved:tab.source,status:t.source===tab.source?'saved':'modified',error:undefined}));
        return true;
      }catch(error){
        let disk:string|undefined,missing=isMissing(error);
        if(rawMessage(error).includes('CONFLICT')){try{disk=(await bridge.read(path)).content;}catch(readError){missing=isMissing(readError);}}
        patch(path,t=>({...t,status:missing?'missing':disk!==undefined?'conflict':'error',error:message(error),disk}));
        return false;
      }
    })();
    inFlight.current.set(path,task);
    try{return await task;}finally{inFlight.current.delete(path);}
  };
  /** A page deleted on disk keeps its draft and must not block other work. `strict` also stops for those. */
  const flushAll=async(strict=false)=>{
    for(const {path} of tabsRef.current){
      if(await saveDoc(path))continue;
      if(strict||tabsRef.current.find(t=>t.path===path)?.status!=='missing')return false;
    }
    return true;
  };
  flushRef.current=flushAll;
  reconcileRef.current=async()=>{
    if(busyRef.current||!rootRef.current)return;
    await refresh();
    for(const {path} of [...tabsRef.current]){
      const before=tabsRef.current.find(t=>t.path===path);
      if(!before||inFlight.current.has(path))continue;
      let disk:string|undefined,failure:unknown;
      try{disk=(await bridge.read(path)).content;}catch(error){failure=error;}
      patch(path,tab=>{
        // A save that ran during this read makes the result stale. Its own disk event follows.
        if(tab.saved!==before.saved||inFlight.current.has(path))return tab;
        if(disk===undefined)return {...tab,status:isMissing(failure)?'missing':'error',error:message(failure),disk:undefined};
        const settled={...tab,disk:undefined,error:undefined};
        if(disk===tab.saved)return ['missing','error','conflict'].includes(tab.status)?{...settled,status:unsaved(tab)?'modified':'saved'}:tab;
        if(!unsaved(tab)||tab.source===disk)return {...settled,source:disk,saved:disk,status:'saved'};
        return {...tab,status:'conflict',disk};
      });
    }
  };
  useEffect(()=>{
    let active=true;bridge.openLast().then(async({workspace:w,unavailable})=>{
      if(!active)return;
      await loadWorkspace(w,!unavailable);
      if(unavailable){
        const retry=()=>{setToast(null);void bridge.openRoot(unavailable.root).then(next=>loadWorkspace(next)).catch(error=>notify('Still could not open '+basename(unavailable.root)+'. '+message(error),retry,'Try again',true));};
        notify('Could not open '+unavailable.root+'. '+message(unavailable.reason)+' Showing the samples instead.',retry,'Try again',true);
      }
    }).catch(e=>notify(message(e)));
    let timer:ReturnType<typeof setTimeout>;let unlisten:()=>void=()=>{};
    bridge.watch(()=>{clearTimeout(timer);timer=setTimeout(()=>void reconcileRef.current().catch(e=>notify(message(e))),220);}).then(fn=>{if(active)unlisten=fn;else fn();});
    return()=>{active=false;clearTimeout(timer);unlisten();};
  },[]);
  useEffect(()=>{
    const timers=tabs.filter(t=>t.status==='modified').map(t=>setTimeout(()=>void saveDoc(t.path),700));
    const stored=syncDrafts(rootRef.current,tabs);
    if(!stored&&!draftsFull.current)notify('There is no room left for recovery drafts. Autosave still works, but unsaved text would not survive a crash.');
    draftsFull.current=!stored;
    return()=>timers.forEach(clearTimeout);
  },[tabs]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!commandKey(e))return;
      if(e.key===','){e.preventDefault();openSettings();return;}
      if(e.key.toLowerCase()==='s'){e.preventDefault();void flushRef.current();}
      if(e.key.toLowerCase()==='k'){e.preventDefault();setSearch(s=>!s);setQuery('');}
      if(e.key.toLowerCase()==='n'){e.preventDefault();setDialog({kind:e.shiftKey?'folder':'create',path:'',value:e.shiftKey?'New folder':'new-page.mdx'});}
      if(e.key==='\\'){e.preventDefault();setSidebar(s=>!s);}
    };
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{
    const close=(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest('.context-menu,.mode-anchor')){setContext(null);setModeMenu(false);}};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){if(settingsOpen){closeSettings();return;}setSearch(false);setContext(null);setModeMenu(false);if(!busyRef.current)setDialog(null);}};
    window.addEventListener('mousedown',close);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('mousedown',close);window.removeEventListener('keydown',escape);};
  },[settingsOpen]);
  useEffect(()=>{
    if(!native)return;
    let off:()=>void=()=>{};let alive=true;
    getCurrentWindow().onCloseRequested(async e=>{e.preventDefault();if(await flushRef.current(true))await getCurrentWindow().destroy();else setCloseWarning(true);}).then(fn=>{if(alive)off=fn;else fn();});
    return()=>{alive=false;off();};
  },[]);
  const current=tabs.find(t=>t.path===active);
  useEffect(()=>{if(native)void getCurrentWindow().setTitle((current?titleFromSource(current.source,basename(current.path))+' — ':'')+'Inkdive');},[active,current?.source]);
  const chooseFolder=async()=>{
    if(!await flushAll()){notify('Resolve pending save conflicts before switching folders.');return;}
    try{const w=await bridge.pickFolder();if(w)await loadWorkspace(w);}catch(e){notify(message(e));}
  };
  const closeTab=async(path:string)=>{
    if(!await saveDoc(path)){
      setActive(path);
      notify(tabsRef.current.find(t=>t.path===path)?.status==='missing'?'This page was deleted on disk. Save it again or discard your edits first.':'Save or resolve this page before closing it.');
      return;
    }
    const remaining=tabsRef.current.filter(t=>t.path!==path);commit(remaining);if(active===path)setActive(remaining.at(-1)?.path||'');
  };
  const startCreate=(directory=false,folder='')=>{setContext(null);setDialog({kind:directory?'folder':'create',path:folder,value:(folder?folder+'/':'')+(directory?'New folder':'new-page.mdx')});};
  const startMove=(from:string,folder?:string)=>{setContext(null);setDialog({kind:'move',path:from,value:folder===undefined?from:(folder?folder+'/':'')+basename(from)});};
  const restore=async(id:string)=>{
    try{const path=await bridge.restore(id);setLastDeleted(null);localStorage.removeItem('inkdive.lastDeleted');await refresh();notify('Restored '+basename(path)+'.');}catch(e){notify(message(e));}
  };
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(!dialog||busy)return;
    if(!await flushAll()){setDialog({...dialog,error:'Resolve pending save conflicts before changing files.'});return;}
    setBusy(true);busyRef.current=true;
    try{
      if(dialog.kind==='delete'){
        const item=await bridge.remove(dialog.path),record={...item,root:rootRef.current};setLastDeleted(record);writeStored('inkdive.lastDeleted',record);
        const remaining=tabsRef.current.filter(t=>t.path!==dialog.path&&!t.path.startsWith(dialog.path+'/'));commit(remaining);if(!remaining.some(t=>t.path===active))setActive(remaining.at(-1)?.path||'');
        setDialog(null);await refresh();notify('Moved '+basename(dialog.path)+' to recovery.',()=>void restore(item.id),'Undo');
      }else{
        let value=dialog.value.trim();
        if(!value||value.startsWith('/')||value.split('/').some(s=>!s||s==='.'||s==='..'||s.startsWith('.inkdive-')))throw new Error('Use a relative path inside this folder.');
        if(dialog.kind==='move'){
          if(value===dialog.path){setDialog(null);return;}
          if(!dialog.plan){
            const files=await bridge.texts(),paths=flatten(workspace?.entries||[]).map(e=>e.path);
            const plan=planMove(files,dialog.path,value,paths);
            setDialog({...dialog,value,plan,error:undefined});return;
          }
          await bridge.move(dialog.path,value,dialog.plan.patches);
          const next:DocumentTab[]=[];
          for(const tab of tabsRef.current){
            const path=movedPath(tab.path,dialog.path,value);
            if(path!==tab.path)removeDraft(rootRef.current,tab.path);
            // The move is already done, so a page that cannot be read must not turn it into a failure.
            try{
              const disk=(await bridge.read(path)).content;
              next.push(unsaved(tab)?{...tab,path,status:'conflict',disk}:{...tab,path,source:disk,saved:disk,status:'saved',error:undefined,disk:undefined});
            }catch(error){next.push({...tab,path,status:isMissing(error)?'missing':'error',error:message(error),disk:undefined});}
          }
          commit(next);setActive(movedPath(active,dialog.path,value));await refresh();setDialog(null);
          notify('Moved '+basename(value)+' · updated '+dialog.plan.patches.length+' file'+(dialog.plan.patches.length===1?'':'s')+'.');
        }else{
          if(dialog.kind==='create'&&!basename(value).includes('.'))value+='.mdx';
          await bridge.create(value,dialog.kind==='folder',mdx(value)?'# '+basename(value).replace(/\.mdx?$/,'').replace(/[-_]/g,' ')+'\n\n':'');
          await refresh();setDialog(null);if(dialog.kind==='create')await openFile(value);
        }
      }
    }catch(error){setDialog(d=>d?{...d,error:message(error)}:d);}
    finally{setBusy(false);busyRef.current=false;}
  };
  const resolveConflict=(keep:boolean)=>{
    if(!current||current.disk===undefined)return;
    patch(current.path,t=>({...t,source:keep?t.source:t.disk!,saved:t.disk!,disk:undefined,status:keep?'modified':'saved',error:undefined}));
  };
  const saveMissing=async(tab:DocumentTab)=>{
    patch(tab.path,t=>({...t,status:'saving'}));
    try{
      await bridge.create(tab.path,false,tab.source);
      patch(tab.path,t=>({...t,saved:tab.source,status:t.source===tab.source?'saved':'modified',error:undefined}));
      await refresh();
    }catch(error){
      patch(tab.path,t=>({...t,status:'missing'}));notify(message(error));
      await reconcileRef.current(); // The file may have come back in the meantime.
    }
  };
  const discardMissing=(path:string)=>{
    removeDraft(rootRef.current,path);
    const remaining=tabsRef.current.filter(t=>t.path!==path);commit(remaining);if(active===path)setActive(remaining.at(-1)?.path||'');
  };
  const setMode=(mode:'visual'|'source')=>{if(current)patch(current.path,t=>({...t,mode}));setModeMenu(false);};
  const entries=workspace?.entries||[];
  const all=flatten(entries),results=all.filter(e=>!e.directory&&editable(e.path)&&e.path.toLowerCase().includes(query.toLowerCase()));
  return <div className={'app'+(native?' native':'')+(sidebar?'':' sidebar-hidden')}>
    <aside className="sidebar">
      <div className="brand" data-tauri-drag-region="deep"><Mark size={20}/><span>Inkdive</span><span className="brand-dot"/></div>
      <nav className="workspace-actions">
        <button onClick={()=>startCreate()}><Plus size={19}/>New page<span className="shortcut">⌘ N</span></button>
        <button onClick={()=>{setSearch(true);setQuery('');}}><Search size={18}/>Search<span className="shortcut">⌘ K</span></button>
        <button onClick={()=>void chooseFolder()}><FolderOpen size={18}/>Open folder</button>
      </nav>
      <div className="tree-heading"><span>DOCUMENTATION</span><div><IconButton label="New folder" onClick={()=>startCreate(true)}><FolderPlus size={14}/></IconButton><IconButton label="New page" onClick={()=>startCreate()}><Plus size={16}/></IconButton></div></div>
      <div className="file-tree" onDragOver={e=>{if(e.target===e.currentTarget)e.preventDefault();}} onDrop={e=>{if(e.target===e.currentTarget){e.preventDefault();const from=e.dataTransfer.getData('text/inkdive-path');if(from)startMove(from,'');}}}>
        <Tree entries={entries} active={active} onOpen={p=>void openFile(p)} onMenu={(entry,x,y)=>setContext({entry,x:Math.min(x,window.innerWidth-220),y:Math.min(y,window.innerHeight-230)})} onDrop={startMove}/>
        {!entries.length&&<p className="sidebar-empty">Open a folder to find your pages.</p>}
      </div>
      <footer className="sidebar-footer"><div className="workspace-avatar"><BookOpen size={16}/></div><div><strong>{workspace?.name||'Your workspace'}</strong><span><span className="status-dot"/>Local files</span></div><IconButton label="Editor settings" onClick={openSettings}><Settings2 size={16}/></IconButton><IconButton label="Workspace options" onClick={()=>setContext({entry:{path:'',name:'Workspace',directory:true},x:16,y:window.innerHeight-214})}><MoreHorizontal size={17}/></IconButton></footer>
    </aside>
    <main className="workspace">
      <div className="tab-strip" data-tauri-drag-region="deep">
        {!sidebar&&<IconButton label="Show sidebar" onClick={()=>setSidebar(true)}><PanelLeft size={17}/></IconButton>}
        <div className="document-tabs" role="tablist" aria-label="Open documents">{tabs.map(tab=><div key={tab.path} className={'document-tab'+(active===tab.path?' active':'')}><button role="tab" aria-selected={active===tab.path} onClick={()=>setActive(tab.path)}><FileText size={14}/><span>{mdx(tab.path)?titleFromSource(tab.source,basename(tab.path)):basename(tab.path)}</span>{tab.source!==tab.saved&&<span className="unsaved-dot"/>}</button><button className="close-tab" aria-label={'Close '+basename(tab.path)} onClick={()=>void closeTab(tab.path)}><X size={12}/></button></div>)}</div>
        <IconButton label="New document" onClick={()=>startCreate()}><Plus size={18}/></IconButton>
        <div className="titlebar-space"/>
        <span className="local-label"><span className="status-dot"/>On your Mac</span>
      </div>
      <header className="document-topbar">
        <div className="document-location"><IconButton label={sidebar?'Hide sidebar':'Show sidebar'} onClick={()=>setSidebar(!sidebar)}><PanelLeft size={17}/></IconButton>{current&&<><span className="path-label">{current.path}</span><span className={'save-status '+(current.status==='missing'?'conflict':current.status)}>{current.status==='saving'?<LoaderCircle className="spin" size={12}/>:current.status==='saved'?<Check size={12}/>:['error','conflict','missing'].includes(current.status)?<AlertCircle size={12}/>:<span className="unsaved-dot"/>}{({saved:'Saved',modified:'Unsaved',saving:'Saving',conflict:'Conflict',error:'Save failed',missing:'Deleted on disk'})[current.status]}</span></>}</div>
        <div className="document-controls">{current&&<><div className="mode-anchor"><button className="mode-button" aria-label="Editing mode" aria-expanded={modeMenu} onClick={()=>setModeMenu(!modeMenu)}>{current.mode==='visual'?<Pencil size={15}/>:<Code2 size={16}/>}<span>{current.mode==='visual'?'Editing':'MDX source'}</span><ChevronDown size={12}/></button>{modeMenu&&<div className="context-menu mode-menu"><button disabled={!mdx(current.path)} onClick={()=>setMode('visual')}><Pencil size={15}/>Visual editing{current.mode==='visual'&&<Check size={14}/>}</button><button onClick={()=>setMode('source')}><Code2 size={16}/>MDX source{current.mode==='source'&&<Check size={14}/>}</button></div>}</div><span className="topbar-divider"/><IconButton label="Page options" onClick={()=>setContext({entry:all.find(e=>e.path===current.path)||{path:current.path,name:basename(current.path),directory:false},x:window.innerWidth-222,y:90})}><Ellipsis size={18}/></IconButton></>}</div>
      </header>
      {current?.status==='conflict'&&<div className="conflict-banner"><AlertCircle size={16}/><span>This file changed on disk. Your edits are safe.</span><button onClick={()=>resolveConflict(false)}>Use disk version</button><button onClick={()=>resolveConflict(true)}>Keep my edits</button></div>}
      {current?.status==='missing'&&<div className="conflict-banner"><AlertCircle size={16}/><span>This page was deleted or moved outside Inkdive. Its text is still here.</span><button onClick={()=>discardMissing(current.path)}>{unsaved(current)?'Discard edits':'Close page'}</button><button onClick={()=>void saveMissing(current)}>Save it again</button></div>}
      {current?.status==='error'&&<div className="conflict-banner error"><AlertCircle size={16}/><span>{current.error}</span><button onClick={()=>void saveDoc(current.path)}>Retry save</button></div>}
      <div className="editor-scroll">{tabs.map(tab=><Pane key={tab.path} tab={tab} active={tab.path===active} handleVisibility={handleVisibility} onChange={source=>patch(tab.path,t=>({...t,source,status:t.status==='conflict'||t.status==='missing'?t.status:source===t.saved?'saved':'modified',error:undefined}))} onMode={mode=>patch(tab.path,t=>({...t,mode}))}/>)}
      {!current&&<div className="empty-workspace"><BookOpen size={34} strokeWidth={1}/><h1>A little room to write.</h1><p>Open a page from your sidebar, or start with a new one.</p><button className="primary-button" onClick={()=>startCreate()}><Plus size={16}/>New page</button><button className="quiet-button" onClick={()=>void chooseFolder()}>Open a folder <ArrowUpRight size={14}/></button></div>}
      </div>
    </main>
    {context&&<div className="context-menu" style={{left:context.x,top:context.y}}><div className="menu-heading">{context.entry.name}</div>
      {context.entry.directory&&<><button onClick={()=>startCreate(false,context.entry.path)}><FilePlus2 size={15}/>New page</button><button onClick={()=>startCreate(true,context.entry.path)}><FolderPlus size={15}/>New folder</button></>}
      {context.entry.path&&<><button onClick={()=>startMove(context.entry.path)}><Pencil size={15}/>Rename</button><button onClick={()=>startMove(context.entry.path)}><Move size={15}/>Move to…</button><hr/><button className="danger-text" onClick={()=>{setDialog({kind:'delete',path:context.entry.path,value:''});setContext(null);}}><Trash2 size={15}/>Delete</button></>}
      {!context.entry.path&&<><button onClick={()=>void chooseFolder()}><FolderOpen size={15}/>Open another folder</button><button onClick={openSettings}><Settings2 size={15}/>Editor settings</button>{lastDeleted?.root===rootRef.current&&<button onClick={()=>{setContext(null);void restore(lastDeleted.id);}}><RotateCcw size={15}/>Restore last deletion</button>}</>}
    </div>}
    {search&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSearch(false);}}><div className="search-dialog" role="dialog" aria-modal="true" aria-label="Search files"><div className="search-field"><Search size={19}/><input autoFocus placeholder="Search your pages…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&results[0])void openFile(results[0].path);}}/><kbd>esc</kbd></div><div className="search-results">{results.slice(0,30).map(e=><button key={e.path} onClick={()=>void openFile(e.path)}><FileText size={17}/><span>{e.name.replace(/\.mdx?$/,'')}<small>{parent(e.path)||'Documentation'}</small></span><ArrowUpRight size={14}/></button>)}{!results.length&&<p>No pages found.</p>}</div><footer><Command size={12}/>K to search · Enter to open</footer></div></div>}
    {dialog&&<div className="modal-backdrop"><form className="file-dialog" role="dialog" aria-modal="true" aria-label={dialog.kind==='delete'?'Delete item':dialog.kind==='move'?'Rename or move':dialog.kind==='folder'?'New folder':'New page'} onSubmit={submit}><div className="dialog-heading"><h2>{dialog.kind==='delete'?'Delete '+basename(dialog.path)+'?':dialog.kind==='move'?(dialog.plan?'Review this move':'Rename or move'):dialog.kind==='folder'?'New folder':'New page'}</h2><IconButton label="Cancel" onClick={()=>{if(!busy)setDialog(null);}}><X size={18}/></IconButton></div>
      {dialog.kind==='delete'?<p>This item will move to your workspace’s recovery folder. You can restore the last deletion from Workspace options.</p>:<label className="path-input-label">Path inside {workspace?.name}<input autoFocus value={dialog.value} disabled={busy||!!dialog.plan} onChange={e=>setDialog({...dialog,value:e.target.value,error:undefined})} onFocus={e=>{if(!dialog.plan)e.currentTarget.select();}} placeholder="guides/new-page.mdx"/></label>}
      {dialog.plan&&<div className="move-review"><p><strong>{dialog.plan.patches.length} file{dialog.plan.patches.length===1?'':'s'}</strong> will receive reference updates.</p>{dialog.plan.patches.map(p=><div className="review-path" key={p.path}><FileText size={13}/>{p.path}</div>)}{dialog.plan.warnings.length>0&&<div className="review-warnings"><strong>Manual review</strong>{dialog.plan.warnings.map(w=><p key={w}>{w}</p>)}</div>}</div>}
      {dialog.error&&<p className="dialog-error">{dialog.error}</p>}
      <footer>{dialog.plan?<button type="button" className="quiet-button" disabled={busy} onClick={()=>setDialog({...dialog,plan:undefined})}><ArrowLeft size={14}/>Back</button>:<button type="button" className="quiet-button" disabled={busy} onClick={()=>setDialog(null)}>Cancel</button>}<button type="submit" className={'primary-button'+(dialog.kind==='delete'?' danger':'')} disabled={busy}>{busy?<LoaderCircle size={15} className="spin"/>:null}{dialog.kind==='delete'?'Delete':dialog.kind==='move'?(dialog.plan?'Move & update references':'Review move'):dialog.kind==='folder'?'Create folder':'Create page'}</button></footer>
    </form></div>}
    {settingsOpen&&<EditorSettings settings={handleVisibility} onToggle={key=>setHandleVisibility(previous=>toggleHandleVisibility(previous,key))} onClose={closeSettings}/>}
    {closeWarning&&<div className="modal-backdrop"><div className="file-dialog" role="dialog" aria-modal="true" aria-label="Unsaved edits"><h2>Some edits still need your attention.</h2><p>Resolve save conflicts before closing. Your current drafts are also kept for recovery.</p><footer><button className="quiet-button" onClick={()=>{if(native)void getCurrentWindow().destroy();}}>Close and recover later</button><button className="primary-button" onClick={()=>setCloseWarning(false)}>Keep editing</button></footer></div></div>}
    {toast&&<div className="toast" role="status"><Check size={15}/><span>{toast.text}</span>{toast.action&&<button onClick={toast.action}>{toast.actionLabel}</button>}<IconButton label="Dismiss" onClick={()=>setToast(null)}><X size={13}/></IconButton></div>}
  </div>;
}
