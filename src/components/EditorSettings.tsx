import { X } from 'lucide-react';
import type { HandleVisibility } from '../lib/handle-settings';

const placements: { key: keyof HandleVisibility; title: string; description: string }[] = [
  { key: 'hover', title: 'Show handle on hover', description: 'Fade in beside the block under your pointer; fade out when you move away.' },
  { key: 'options', title: 'Show handle in options toolbar', description: 'Add a drag handle to the formatting toolbar when you select text.' },
  { key: 'focused', title: 'Show handle on click or focus', description: 'Reveal the active block’s handle, then fade it out when your pointer moves away.' },
];

export function EditorSettings({ settings, onToggle, onClose }: {
  settings: HandleVisibility;
  onToggle: (key: keyof HandleVisibility) => void;
  onClose: () => void;
}) {
  const enabled = Object.values(settings).filter(Boolean).length;
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="file-dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="editor-settings-title"
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'));
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <header className="dialog-heading">
        <h2 id="editor-settings-title">Editor settings</h2>
        <button autoFocus type="button" className="icon-button" aria-label="Close settings" onClick={onClose}><X size={18}/></button>
      </header>
      <fieldset className="handle-settings">
        <legend>Block handles</legend>
        <p>Hover and click/focus are alternative modes. The toolbar handle works independently.</p>
        {placements.map(({ key, title, description }) => {
          const lastSelected = settings[key] && enabled === 1;
          return <label className={'setting-choice' + (lastSelected ? ' last-selected' : '')} key={key}>
            <input id={'handle-setting-' + key} name={'handle-' + key} type="checkbox" checked={settings[key]} disabled={lastSelected} onChange={() => onToggle(key)} aria-describedby="handle-settings-hint"/>
            <span><strong>{title}</strong><small>{description}</small></span>
          </label>;
        })}
        <p className="settings-hint" id="handle-settings-hint">At least one placement must stay selected. Changes save automatically.</p>
      </fieldset>
      <footer><span className="settings-shortcut">⌘,</span><button type="button" className="primary-button" onClick={onClose}>Done</button></footer>
    </section>
  </div>;
}
