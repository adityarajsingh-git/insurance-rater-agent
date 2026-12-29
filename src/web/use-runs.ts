import { useEffect, useState } from 'react';
import type { RunRecord } from '../server/runs';
import { api } from './lib';
import { mapLimit } from './portfolio-data';

export type RunsLoad = { state: 'loading'; done: number; total: number } | { state: 'error'; message: string } | { state: 'ready'; runs: RunRecord[]; skipped: number };

/** Loads every full run (6 at a time) for the screens that report across the whole history. `reload` retries. */
export function useAllRuns(): [RunsLoad, () => void] {
  const [load, setLoad] = useState<RunsLoad>({ state: 'loading', done: 0, total: 0 });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading', done: 0, total: 0 });
    (async () => {
      const list = await api.list();
      let done = 0;
      let skipped = 0;
      const runs = await mapLimit(list, 6, async (s) => {
        const r = await api.get(s.id).catch(() => null);
        if (!r) skipped++;
        if (live) setLoad({ state: 'loading', done: ++done, total: list.length });
        return r;
      });
      if (live) setLoad({ state: 'ready', runs: runs.flatMap((r) => (r ? [r] : [])), skipped });
    })().catch((e: Error) => live && setLoad({ state: 'error', message: e.message }));
    return () => {
      live = false;
    };
  }, [attempt]);
  return [load, () => setAttempt((a) => a + 1)];
}
