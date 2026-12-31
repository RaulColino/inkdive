import { AlertCircle } from 'lucide-react';
import { unsaved } from '../lib/documents';
import type { Documents } from '../lib/use-documents';
import type { DocumentTab } from '../types';

/** What to do about a page that cannot be saved. */
export function DocumentBanner({ tab, documents }: { tab: DocumentTab; documents: Documents }) {
  const { path, status } = tab;
  if (status === 'conflict') return <div className="conflict-banner">
    <AlertCircle size={16}/><span>This file changed on disk. Your edits are safe.</span>
    <button onClick={() => documents.resolve(path, false)}>Use disk version</button>
    <button onClick={() => documents.resolve(path, true)}>Keep my edits</button>
  </div>;
  if (status === 'missing') return <div className="conflict-banner">
    <AlertCircle size={16}/><span>This page was deleted or moved outside Inkdive. Its text is still here.</span>
    <button onClick={() => documents.discard(path)}>{unsaved(tab) ? 'Discard edits' : 'Close page'}</button>
    <button onClick={() => void documents.saveAgain(tab)}>Save it again</button>
  </div>;
  if (status === 'error') return <div className="conflict-banner error">
    <AlertCircle size={16}/><span>{tab.error}</span>
    <button onClick={() => void documents.save(path)}>Retry save</button>
  </div>;
  return null;
}
