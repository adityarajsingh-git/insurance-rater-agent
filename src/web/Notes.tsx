import { useState, type FormEvent } from 'react';
import { NOTE_MAX, TAG_MAX, normaliseTags, type RunRecord } from '../server/runs';
import { Icon } from './ui';

/** Free-text note and comma-separated tags on a run; both show in history search and the Portfolio CSV. */
export function Notes({ run, onSave }: { run: RunRecord; onSave: (note: string, tags: string[]) => Promise<void> }) {
  const [note, setNote] = useState(run.note ?? '');
  const [tags, setTags] = useState((run.tags ?? []).join(', '));
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const dirty = note.trim() !== (run.note ?? '') || tags.split(',').map((t) => t.trim()).filter(Boolean).join(',') !== (run.tags ?? []).join(',');

  async function submit(e: FormEvent) {
    e.preventDefault();
    let list: string[];
    try {
      list = normaliseTags(tags);
    } catch (err) {
      return setState({ kind: 'error', message: (err as Error).message });
    }
    setState({ kind: 'saving' });
    try {
      await onSave(note.trim(), list);
      setTags(list.join(', '));
      setState({ kind: 'saved' });
    } catch (err) {
      setState({ kind: 'error', message: (err as Error).message });
    }
  }

  return (
    <section className="card notes" aria-labelledby="notes-title">
      <div className="section-head"><h2 id="notes-title">Notes</h2></div>
      <form onSubmit={submit}>
        <label className="field">
          <span className="muted">Note</span>
          <textarea className="text-input" rows={3} maxLength={NOTE_MAX} value={note} placeholder="Anything worth remembering about this policy" onChange={(e) => (setNote(e.target.value), setState({ kind: 'idle' }))} />
        </label>
        <label className="field">
          <span className="muted">Tags, separated by commas</span>
          <input className="text-input" value={tags} maxLength={200} placeholder="e.g. renewal call, fleet" onChange={(e) => (setTags(e.target.value), setState({ kind: 'idle' }))} />
        </label>
        <div className="form-actions">
          <button type="submit" className="primary" disabled={!dirty || state.kind === 'saving'}>{state.kind === 'saving' ? 'Saving…' : 'Save notes'}</button>
          {state.kind === 'saved' && !dirty && <span className="muted" role="status"><Icon name="ok" size={14} /> Saved</span>}
          {state.kind === 'error' && <span className="alert error small" role="alert"><Icon name="bad" /> {state.message}</span>}
          <span className="muted">Tags up to {TAG_MAX} characters each.</span>
        </div>
      </form>
    </section>
  );
}
