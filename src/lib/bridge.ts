import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type { DiskFile, Entry, TextPatch, Workspace } from '../types';
import { movedPath, parent } from './references';

export const native = isTauri();
/** The app serves draw.io from an address of its own, so that it cannot reach the app or its files. */
export const drawio = native ? 'drawio://localhost/index.html' : '/drawio/index.html';
const rawSamples = import.meta.glob('../../samples/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const initialSamples = Object.fromEntries(Object.entries(rawSamples).map(([p,c]) => [p.replace('../../samples/', ''), c]));
function readDemo(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem('inkdive.demo') || 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>;
  } catch { /* Fall back to bundled samples. */ }
  return { ...initialSamples };
}
let demo: Record<string,string> = readDemo();
const folders = new Set<string>();
const deleted = new Map<string,{path:string; files:Record<string,string>}>();
function persist() { try { localStorage.setItem('inkdive.demo', JSON.stringify(demo)); } catch { /* Storage may be full or unavailable. */ } }
export function flatten(entries: Entry[]): Entry[] { return entries.flatMap(e => [e, ...flatten(e.children || [])]); }
function tree(): Entry[] {
  const dirs = new Set([...folders]);
  for (const path of Object.keys(demo)) {
    let dir = parent(path);
    while (dir) { dirs.add(dir); dir = parent(dir); }
  }
  const all: Entry[] = [...Object.keys(demo).map(path => ({ path, name:path.split('/').pop()!, directory:false, children:[] })),
    ...[...dirs].map(path => ({ path, name:path.split('/').pop()!, directory:true, children:[] }))];
  const build = (folder: string): Entry[] => all.filter(e => parent(e.path) === folder).sort((a,b) => Number(b.directory)-Number(a.directory) || a.name.localeCompare(b.name)).map(e => ({...e, children:e.directory ? build(e.path):[]}));
  return build('');
}
export const bridge = {
  async showInFinder(path: string): Promise<void> {
    if (!native) throw new Error('Show in Finder is available in the Inkdive desktop app.');
    return invoke('show_in_finder', { path });
  },
  async downloadPdf(name: string, pdf: Blob): Promise<boolean> {
    if (native) return invoke('export_pdf', { name, data: Array.from(new Uint8Array(await pdf.arrayBuffer())) });
    const url = URL.createObjectURL(pdf), link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  },
  async openRoot(root:string): Promise<Workspace> { return invoke('open_workspace',{root}); },
  /** Falls back to the samples, and says why, when the previous project cannot be opened. */
  async openLast(): Promise<{workspace:Workspace;unavailable?:{root:string;reason:unknown}}> {
    let root: string | null = null;
    try { root = localStorage.getItem('inkdive.projectRoot'); } catch { /* Ignore storage errors. */ }
    if(native&&root){try{return {workspace:await bridge.openRoot(root)};}catch(reason){return {workspace:await bridge.openSample(),unavailable:{root,reason}};}}
    return {workspace:await bridge.openSample()};
  },
  async openSample(): Promise<Workspace> {
    if (native) return invoke('open_workspace', {root:await invoke<string>('sample_path')});
    return {root:'/Sample documentation', name:'Sample documentation', entries:tree()};
  },
  async pickFolder(): Promise<Workspace | null> {
    if (!native) throw new Error('Choose a local folder in the Inkdive desktop app. The browser preview uses sample files.');
    const root = await open({directory:true,multiple:false,title:'Open documentation folder'});
    return typeof root === 'string' ? invoke('open_workspace',{root}) : null;
  },
  async list(): Promise<Entry[]> { return native ? invoke('list_workspace') : tree(); },
  async read(path: string): Promise<DiskFile> {
    if (native) return invoke('read_file',{path});
    if (!(path in demo)) throw new Error('MISSING: This item no longer exists on disk.');
    return {path,content:demo[path]};
  },
  async write(path:string, content:string, expected:string) {
    if (native) return invoke<void>('write_file',{path,content,expected});
    if (!(path in demo)) throw new Error('MISSING: This item no longer exists on disk.');
    if (demo[path] !== expected) throw new Error('CONFLICT: This file changed on disk.');
    demo[path]=content; persist();
  },
  async create(path:string,directory:boolean,content:string) {
    if (native) return invoke<void>('create_entry',{path,directory,content});
    if (path in demo || folders.has(path)) throw new Error('That path already exists.');
    if (directory) folders.add(path); else demo[path]=content; persist();
  },
  async texts(): Promise<DiskFile[]> { return native ? invoke('read_workspace_text') : Object.entries(demo).filter(([p])=>/\.(mdx?|json|[jt]sx?|mjs)$/i.test(p)).map(([path,content])=>({path,content})); },
  async move(from:string,to:string,patches:TextPatch[]) {
    if (native) return invoke<void>('move_entry',{from,to,patches});
    if (to in demo || folders.has(to)) throw new Error('The destination already exists.');
    for (const p of patches) if (demo[p.path]!==p.expected) throw new Error('CONFLICT: A file changed.');
    const next={...demo}; for(const p of patches) next[p.path]=p.content;
    demo=Object.fromEntries(Object.entries(next).map(([p,c])=>[movedPath(p,from,to),c]));
    for(const dir of [...folders]) {folders.delete(dir);folders.add(movedPath(dir,from,to));} persist();
  },
  async remove(path:string): Promise<{id:string;path:string}> {
    if(native) return invoke('delete_entry',{path});
    const id=Date.now().toString(), files=Object.fromEntries(Object.entries(demo).filter(([p])=>p===path||p.startsWith(path+'/')));
    deleted.set(id,{path,files}); for(const p of Object.keys(files)) delete demo[p]; folders.delete(path);persist(); return {id,path};
  },
  async restore(id:string): Promise<string> {
    if(native) return invoke('restore_entry',{id});
    const item=deleted.get(id);if(!item) throw new Error('Recovery entry unavailable.');
    demo={...demo,...item.files};deleted.delete(id);persist();return item.path;
  },
  async watch(callback:()=>void) { return native ? listen('workspace-changed',callback) : ()=>{}; },
  async image(path:string): Promise<string> {
    if(native) return invoke('image_data',{path});
    const source=demo[path];
    if(!source) throw new Error('Image not found.');
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source);
  },
};
