import { useState } from 'react';
import type { DragEvent } from 'react';
import { ChevronDown, ChevronRight, Ellipsis, FileText, Folder } from 'lucide-react';
import type { Entry } from '../types';

const DRAGGED = 'text/inkdive-path';
/** The path of a file or folder that was dragged from the tree. */
export const draggedPath = (event: DragEvent) => event.dataTransfer.getData(DRAGGED);

interface Props {
  entries: Entry[];
  active: string;
  depth?: number;
  onOpen: (path: string) => void;
  onMenu: (entry: Entry, x: number, y: number) => void;
  onDrop: (from: string, folder: string) => void;
}
export function FileTree({ entries, active, depth = 0, onOpen, onMenu, onDrop }: Props) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (path: string) => setClosed(previous => {
    const next = new Set(previous);
    if (!next.delete(path)) next.add(path);
    return next;
  });
  return <>{entries.map(entry => {
    const { path, name, directory } = entry, open = directory && !closed.has(path);
    return <div key={path} className="tree-group">
      <div className={'tree-row' + (path === active ? ' active' : '')} style={{ paddingLeft: 14 + depth * 16 }} draggable
        onDragStart={event => { event.dataTransfer.setData(DRAGGED, path); event.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={event => { if (directory) { event.preventDefault(); event.currentTarget.classList.add('drop-target'); } }}
        onDragLeave={event => event.currentTarget.classList.remove('drop-target')}
        onDrop={event => {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.classList.remove('drop-target');
          const from = draggedPath(event);
          if (from && directory) onDrop(from, path);
        }}
        onContextMenu={event => { event.preventDefault(); onMenu(entry, event.clientX, event.clientY); }}>
        <button className="tree-item" title={path} onClick={() => directory ? toggle(path) : onOpen(path)}>
          {directory
            ? <>{open ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}<Folder size={15}/></>
            : <><span className="tree-indent"/><FileText size={15}/></>}
          <span>{name.replace(/\.mdx?$/i, '').replace(/[-_]/g, ' ')}</span>
        </button>
        <button className="row-menu icon-button" aria-label={'Options for ' + name}
          onClick={event => { const { right, bottom } = event.currentTarget.getBoundingClientRect(); onMenu(entry, right, bottom); }}><Ellipsis size={15}/></button>
      </div>
      {open && <FileTree entries={entry.children || []} active={active} depth={depth + 1} onOpen={onOpen} onMenu={onMenu} onDrop={onDrop}/>}
    </div>;
  })}</>;
}
