import type { Pillar } from './drivingWorld';
import type { Condition } from './trial';

/** What goes with a recording: what was set, and where the pillars were, as no topic carries either. */
export interface RecordingNote {
  conditions: Condition[];
  pillars: Pillar[];
}

export const noteText = (note: RecordingNote) => JSON.stringify(note);

const isCondition = (value: unknown): value is Condition =>
  Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string');
const isPillar = (value: unknown): value is Pillar =>
  typeof value === 'object' &&
  value !== null &&
  (['x', 'y', 'radius'] as const).every((key) => Number.isFinite((value as Partial<Pillar>)[key]));

/** Reads the note back; what is not as the app writes it is left out. */
export function parseNote(text: string): RecordingNote {
  let value: Partial<Record<keyof RecordingNote, unknown>> | null = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Recorded by something else than the app.
  }
  const list = (key: keyof RecordingNote): unknown[] => {
    const found = value?.[key];
    return Array.isArray(found) ? found : [];
  };
  return { conditions: list('conditions').filter(isCondition), pillars: list('pillars').filter(isPillar) };
}

/** The bases that were in the recording, by the topic that says where each really was. */
export const recordedBases = (topics: readonly string[]) =>
  topics.flatMap((topic) => /^\/diff_drives\/([^/]+)\/ground_truth$/.exec(topic)?.[1] ?? []).sort();

/** When it was started, read from its name: "12/13 09:05:03". */
export const recordedAt = (id: string) =>
  id.replace(/^run-\d{4}(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/, '$1/$2 $3:$4:$5');

export const sizeText = (bytes: number) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.ceil(bytes / 1e3)} kB`;
