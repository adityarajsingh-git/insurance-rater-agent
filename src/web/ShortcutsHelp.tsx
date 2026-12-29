import { useEffect, useRef } from 'react';
import { SHORTCUTS } from './shortcuts';
import { Icon } from './ui';

/** Native modal dialog: focus is trapped, Escape and the backdrop-free Close button dismiss it, focus returns to the opener. */
export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="shortcuts" aria-labelledby="shortcuts-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="shortcuts-head">
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
      </div>
      <dl className="shortcut-list">
        {SHORTCUTS.map((s) => (
          <div key={s.action}>
            <dt>{s.keys.split(' ').map((k, i) => <span key={i}>{i > 0 && <span className="then">then</span>}<kbd>{k}</kbd></span>)}</dt>
            <dd>{s.label}</dd>
          </div>
        ))}
      </dl>
      <p className="muted shortcut-note">Shortcuts are off while you type in a field.</p>
    </dialog>
  );
}
