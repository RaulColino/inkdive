import { useState } from 'react';
import { ArrowUpRight, Command, FileText, Search, X } from 'lucide-react';
import { IconButton } from './IconButton';
import { isText } from '../lib/documents';
import { parent } from '../lib/references';
import type { Entry } from '../types';
import { useDialogFocus } from '../lib/use-dialog-focus';

export function SearchDialog({ files, onOpen, onClose }: { files: Entry[]; onOpen: (path: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const dialog = useDialogFocus<HTMLDivElement>();
  const results = files.filter(({ path, directory }) => !directory && isText(path) && path.toLowerCase().includes(query.toLowerCase()));
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className="search-dialog" role="dialog" aria-modal="true" aria-label="Search files">
      <div className="search-field">
        <Search size={19}/>
        <input id="search-pages-query" name="query" placeholder="Search your pages…" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && results[0]) onOpen(results[0].path); }}/>
        <kbd>esc</kbd>
        <IconButton label="Close search" onClick={onClose}><X size={18}/></IconButton>
      </div>
      <div className="search-results">
        {results.slice(0, 30).map(({ path, name }) => <button key={path} onClick={() => onOpen(path)}>
          <FileText size={17}/>
          <span>{name.replace(/\.mdx?$/i, '')}<small>{parent(path) || 'Documentation'}</small></span>
          <ArrowUpRight size={14}/>
        </button>)}
        {!results.length && <p>No pages found.</p>}
      </div>
      <footer><Command size={12}/>K to search · Enter to open</footer>
    </div>
  </div>;
}
