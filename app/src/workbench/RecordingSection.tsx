import { useState } from 'react';
import type { Recording } from '../../electron/ipc';
import type { Run } from './drivingWorld';
import { parseNote, recordedAt, sizeText } from './recording';
import { conditionsText, inCm } from './trial';
import type { RecordingPhase, Recordings } from './useRecordings';

export interface RecordingSectionProps {
  recordings: Recordings;
  /** What the replayed bases did so far. */
  runs: Record<string, Run>;
  /** Whether there is something to record now. */
  canRecord: boolean;
  connected: boolean;
  onRecord: () => void;
}

const STATUS: Record<RecordingPhase, string | null> = {
  idle: null,
  starting: '記録の準備をしています…',
  recording: '記録しています。「最初の位置に戻す」を押すと、出発からの走行が入ります。10 分で自動的に終わります。',
  playing: '再生しています。',
  stopping: '終えています…',
};

/** Records what the topics carry with `ros2 bag`, and replays a recording beside the run now. */
export function RecordingSection({ recordings, runs, canRecord, connected, onRecord }: RecordingSectionProps) {
  const [asking, setAsking] = useState<string | null>(null);
  const { phase, shown, error } = recordings;
  const isRecording = phase === 'starting' || phase === 'recording';
  const list = recordings.recordings ?? [];

  const row = (recording: Recording) => {
    const at = recordedAt(recording.id);
    const { conditions } = parseNote(recording.note);
    return (
      <tr key={recording.id} className={shown?.id === recording.id ? 'shown' : undefined}>
        <th scope="row">
          {at}
          <span className="trial-conditions">{conditionsText(conditions)}</span>
        </th>
        <td>{recording.seconds === null ? '途中で切れた' : `${recording.seconds.toFixed(1)} 秒`}</td>
        <td>{sizeText(recording.bytes)}</td>
        <td className="recording-actions">
          {asking === recording.id ? (
            <>
              <button
                type="button"
                className="remove"
                onClick={() => {
                  setAsking(null);
                  void recordings.remove(recording);
                }}
              >
                元に戻せません。削除する
              </button>
              <button type="button" onClick={() => setAsking(null)}>
                やめる
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label={`${at} の記録を再生`}
                disabled={!connected || phase !== 'idle' || recording.seconds === null}
                onClick={() => void recordings.play(recording)}
              >
                再生
              </button>
              <button
                type="button"
                className="remove"
                aria-label={`${at} の記録を削除`}
                disabled={!connected || phase !== 'idle'}
                onClick={() => setAsking(recording.id)}
              >
                削除
              </button>
            </>
          )}
        </td>
      </tr>
    );
  };

  return (
    <section className="trial recording" aria-label="走行の記録">
      <h3>走行の記録</h3>
      <p className="device-note">
        すべてのトピックを <code>ros2 bag</code> で記録する。再生すると、名前の前に <code>/replay</code> を付けたトピックに同じ間隔で流れ、記録した走行が上の図に重なる。いまの車体には届かない。
      </p>
      <div className="trial-settings">
        {isRecording ? (
          <button type="button" disabled={phase === 'starting'} onClick={() => void recordings.stop()}>
            記録を終える
          </button>
        ) : (
          <button type="button" disabled={!canRecord || phase !== 'idle'} onClick={onRecord}>
            記録を始める
          </button>
        )}
        {phase === 'playing' && (
          <button type="button" onClick={() => void recordings.stop()}>
            再生を止める
          </button>
        )}
        {shown && phase !== 'playing' && (
          <button type="button" onClick={recordings.putAway}>
            図から消す
          </button>
        )}
      </div>
      {STATUS[phase] && <p role="status">{STATUS[phase]}</p>}
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {shown &&
        Object.entries(runs).map(([base, { lowest, hits }]) => (
          <p key={base} className="recording-run">
            {recordedAt(shown.id)} の {base}: 最小のすき間 {lowest === null ? '—' : `${inCm(lowest)} cm`}・衝突 {hits} 回
          </p>
        ))}
      {list.length > 0 && (
        <table className="world-results" aria-label="記録の一覧">
          <thead>
            <tr>
              <th scope="col">記録</th>
              <th scope="col">長さ</th>
              <th scope="col">大きさ</th>
              <td />
            </tr>
          </thead>
          <tbody>{list.map(row)}</tbody>
        </table>
      )}
    </section>
  );
}
