import { useCallback, useEffect, useRef, useState } from 'react';
import type { BagApi, IpcResult, Recording } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';

/** `starting` is until the recorder listens to the topics, `stopping` until the file was closed. */
export type RecordingPhase = 'idle' | 'starting' | 'recording' | 'playing' | 'stopping';

export interface Recordings {
  /** The newest first; null until they were read. */
  recordings: Recording[] | null;
  phase: RecordingPhase;
  /** The one whose replay is on the map, also after it has ended. */
  shown: Recording | null;
  error: string | null;
  /** `readNote` reads what goes with the recording right before it starts. */
  record: (readNote: () => Promise<string>) => Promise<void>;
  play: (recording: Recording) => Promise<void>;
  stop: () => Promise<void>;
  putAway: () => void;
  remove: (recording: Recording) => Promise<void>;
}

/** Records and replays one at a time. Either goes on while the tab is hidden. */
export function useRecordings(api: BagApi | undefined, connected: boolean, onReplay: () => void): Recordings {
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [phase, setPhase] = useState<RecordingPhase>('idle');
  const [shown, setShown] = useState<Recording | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Two clicks can come before the first one shows.
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (!api) return;
    const result = await api.list();
    if (result.ok) setRecordings(result.recordings);
    else setError(result.error);
  }, [api]);

  useEffect(() => {
    if (!api || !connected) return;
    let active = true;
    void api.list().then((result) => {
      if (!active) return;
      if (result.ok) setRecordings(result.recordings);
      else setError(result.error);
    });
    return () => {
      active = false;
    };
  }, [api, connected]);
  useEffect(() => api?.onStarted(() => setPhase((before) => (before === 'starting' ? 'recording' : before))), [api]);

  const carryOut = async (first: RecordingPhase, task: () => Promise<IpcResult>) => {
    if (busy.current) return;
    busy.current = true;
    setPhase(first);
    setError(null);
    try {
      const result = await task();
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busy.current = false;
      setPhase('idle');
    }
  };

  const record = async (readNote: () => Promise<string>) => {
    if (!api) return;
    await carryOut('starting', async () => api.record(await readNote()));
    await refresh();
  };
  const play = (recording: Recording) =>
    carryOut('playing', async () => {
      if (!api) return { ok: true };
      setShown(recording);
      onReplay();
      return api.play(recording.id);
    });
  const stop = async () => {
    setPhase('stopping');
    await api?.stop();
  };
  const putAway = useCallback(() => setShown(null), []);
  const remove = async (recording: Recording) => {
    if (!api) return;
    setError(null);
    const result = await api.remove(recording.id);
    if (!result.ok) setError(result.error);
    else setShown((before) => (before?.id === recording.id ? null : before));
    await refresh();
  };

  return { recordings, phase, shown, error, record, play, stop, putAway, remove };
}
