import { useEffect, useState } from 'react';
import { buzzerTopic, deviceNode } from '../ros/devices';
import { MessageTypes, type BoolMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { createWebAudioBeeper, type Beeper } from './beeper';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

export interface BuzzerCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
  /** Makes what plays the tone; returns null where there is no audio. Defaults to Web Audio. */
  createBeeper?: () => Beeper | null;
}

/**
 * One virtual buzzer (/buzzers/<name>), sounding while its input topic says true. By default it
 * is shown, not heard: a beeping app would get in the way in a classroom. The card has a switch
 * for those who want to hear it.
 */
export function BuzzerCard({
  client,
  name,
  connected,
  onError,
  onRemove,
  createBeeper = createWebAudioBeeper,
}: BuzzerCardProps) {
  const node = deviceNode('buzzer', name);
  const [topic, remap] = useDeviceTopic(client, node, buzzerTopic(name), connected, onError);
  // Tagged with its topic, so a remap silences it until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; on: boolean } | null>(null);
  const on = input?.topic === topic && input.on;

  useEffect(
    () => client.subscribe<BoolMessage>(topic, MessageTypes.bool, (message) => setInput({ topic, on: message.data })),
    [client, topic],
  );

  // The beeper exists only while the sound is switched on.
  const [beeper, setBeeper] = useState<Beeper | null>(null);
  const [noAudio, setNoAudio] = useState(false);

  // Releases the audio device when the sound is switched off or the card goes away.
  useEffect(() => () => beeper?.close(), [beeper]);

  useEffect(() => {
    if (!beeper) return;
    if (on) beeper.start();
    else beeper.stop();
  }, [beeper, on]);

  const switchSound = (enabled: boolean) => {
    if (!enabled) {
      setBeeper(null);
      return;
    }
    // Made here, in the click, because browsers allow audio to start only from a user's action.
    const made = createBeeper();
    setBeeper(made);
    setNoAudio(made === null);
  };

  return (
    <section className="device" aria-label={`ブザー ${name}`}>
      <div className="device-header">
        <h3>
          ブザー <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`ブザー ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="buzzer">
        <span className={`buzzer-icon${on ? ' on' : ''}`} aria-hidden="true">
          🔔
        </span>
        <p data-testid="buzzer-state" className={`buzzer-state${on ? ' on' : ''}`}>
          {on ? '鳴っている（ピー）' : '静か'}
        </p>
      </div>
      <label className="buzzer-sound">
        <input
          type="checkbox"
          checked={beeper !== null}
          aria-label={`ブザー ${name} の音を出す`}
          onChange={(e) => switchSound(e.target.checked)}
        />
        音を出す
        {noAudio && <span className="buzzer-sound-note">この環境では音を出せません</span>}
      </label>
      <RemapEditor device={`ブザー ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
