import type { FormEvent } from 'react';
import { ArrowLeft, FileText, LoaderCircle, X } from 'lucide-react';
import { basename } from '../lib/references';
import type { FileAction } from '../lib/use-file-dialog';
import type { MovePlan } from '../types';
import { IconButton } from './IconButton';
import { useDialogFocus } from '../lib/use-dialog-focus';

/** The name of the dialog, its heading, and the button that confirms it. */
function wording({ kind, path, plan }: FileAction): [name: string, heading: string, confirm: string] {
  switch (kind) {
    case 'delete': return ['Delete item', 'Delete ' + basename(path) + '?', 'Delete'];
    case 'move': return ['Rename or move', plan ? 'Review this move' : 'Rename or move', plan ? 'Move & update references' : 'Review move'];
    case 'folder': return ['New folder', 'New folder', 'Create folder'];
    case 'create': return ['New page', 'New page', 'Create page'];
  }
}
function MoveReview({ plan: { patches, warnings } }: { plan: MovePlan }) {
  return <div className="move-review">
    <p><strong>{patches.length} file{patches.length === 1 ? '' : 's'}</strong> will receive reference updates.</p>
    {patches.map(({ path }) => <div className="review-path" key={path}><FileText size={13}/>{path}</div>)}
    {warnings.length > 0 && <div className="review-warnings"><strong>Manual review</strong>{warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
  </div>;
}

interface Props {
  action: FileAction;
  working: boolean;
  workspace?: string;
  onChange: (action: FileAction) => void;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
}
export function FileDialog({ action, working, workspace, onChange, onSubmit, onClose }: Props) {
  const { kind, value, plan, error } = action, [name, heading, confirm] = wording(action);
  const dialog = useDialogFocus<HTMLFormElement>();
  return <div className="modal-backdrop">
    <form ref={dialog} className="file-dialog" role="dialog" aria-modal="true" aria-label={name} onSubmit={onSubmit}>
      <div className="dialog-heading"><h2>{heading}</h2><IconButton label="Cancel" onClick={onClose}><X size={18}/></IconButton></div>
      {kind === 'delete'
        ? <p>This item will move to your workspace’s recovery folder. You can restore the last deletion from Workspace options.</p>
        : <label className="path-input-label">Path inside {workspace}
          <input id="file-dialog-path" name="path" value={value} disabled={working || !!plan} placeholder="guides/new-page.mdx"
            onChange={event => onChange({ ...action, value: event.target.value, error: undefined })}
            onFocus={event => { if (!plan) event.currentTarget.select(); }}/>
        </label>}
      {plan && <MoveReview plan={plan}/>}
      {error && <p className="dialog-error">{error}</p>}
      <footer>
        {plan
          ? <button type="button" className="quiet-button" disabled={working} onClick={() => onChange({ ...action, plan: undefined })}><ArrowLeft size={14}/>Back</button>
          : <button type="button" className="quiet-button" disabled={working} onClick={onClose}>Cancel</button>}
        <button type="submit" className={'primary-button' + (kind === 'delete' ? ' danger' : '')} disabled={working}>
          {working ? <LoaderCircle size={15} className="spin"/> : null}{confirm}
        </button>
      </footer>
    </form>
  </div>;
}
