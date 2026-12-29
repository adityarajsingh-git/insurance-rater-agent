import type { ResultStatus } from '../core/types';
import type { Job } from './Progress';
import { Badge, Icon } from './ui';

export type QueueItem = {
  key: number;
  fileName: string;
  runId?: string;
  state: 'waiting' | 'working' | 'done' | 'failed';
  result?: ResultStatus | null;
  error?: string;
};

/** Progress of a multi-file upload: one row per file, a link to each finished analysis. */
export function BatchQueue({ items, job, onOpen, onDismiss, onRetry }: { items: QueueItem[]; job: Job | null; onOpen: (id: string) => void; onDismiss: () => void; onRetry: (key: number) => void }) {
  const finished = items.filter((i) => i.state === 'done' || i.state === 'failed').length;
  const allDone = finished === items.length;
  const failed = items.filter((i) => i.state === 'failed').length;
  return (
    <section className="card batch" aria-live="polite" aria-label="Batch upload">
      <div className="batch-head">
        <div>
          <h2>{allDone ? `Batch finished: ${items.length - failed} of ${items.length} analysed` : `Analysing ${finished + 1} of ${items.length}`}</h2>
          <p className="muted">
            {allDone
              ? failed
                ? `${failed} file${failed > 1 ? 's' : ''} failed. Retry them here; nothing is uploaded again. The others are saved in History.`
                : 'Every analysis is saved in History.'
              : 'Files are processed one after another. You can keep this tab open while it works.'}
          </p>
        </div>
        {allDone && (
          <button className="ghost" onClick={onDismiss}>
            <Icon name="close" size={14} /> Dismiss
          </button>
        )}
      </div>
      <ol className="batch-list">
        {items.map((it) => (
          <li key={it.key} className={it.state}>
            <span className="batch-state" aria-hidden="true">
              {it.state === 'working' ? <span className="spinner" /> : <Icon name={it.state === 'done' ? 'good' : it.state === 'failed' ? 'bad' : 'neutral'} size={14} />}
            </span>
            <div className="batch-body">
              <strong title={it.fileName}>{it.fileName}</strong>
              <span className="muted">
                {it.state === 'waiting' && 'Waiting'}
                {it.state === 'working' && (job?.label ?? 'Working…')}
                {it.state === 'done' && 'Analysed'}
                {it.state === 'failed' && it.error}
              </span>
              {it.state === 'working' && job?.progress !== undefined && (
                <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(job.progress * 100)}>
                  <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
                </span>
              )}
            </div>
            {it.state === 'done' && it.result && <Badge value={it.result} />}
            {it.state === 'failed' && it.runId && (
              <button disabled={job !== null} onClick={() => onRetry(it.key)} title="Try this file again without uploading it a second time">Retry</button>
            )}
            {it.runId && (it.state === 'done' || it.state === 'failed') && (
              <button className="link" onClick={() => onOpen(it.runId!)}>Open</button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
