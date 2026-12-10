/** Something that can play the tone of a buzzer. */
export interface Beeper {
  /** Starts the tone; does nothing while it is already playing. */
  start(): void;
  stop(): void;
  /** Stops the tone and releases the audio device. */
  close(): void;
}

/** A piezo buzzer: a thin, high square wave. */
const FREQUENCY_HZ = 880;
/** Quiet on purpose: several buzzers may sound at once. */
const VOLUME = 0.05;

/** A beeper that plays through Web Audio, or null where that is not available. */
export function createWebAudioBeeper(
  AudioContextClass: typeof AudioContext | undefined = globalThis.AudioContext,
): Beeper | null {
  if (!AudioContextClass) return null;
  let context: AudioContext;
  try {
    context = new AudioContextClass();
  } catch {
    // No audio device, for example.
    return null;
  }
  let playing: { oscillator: OscillatorNode; gain: GainNode } | null = null;

  const stop = () => {
    if (!playing) return;
    playing.oscillator.stop();
    playing.oscillator.disconnect();
    playing.gain.disconnect();
    playing = null;
  };

  return {
    start() {
      if (playing) return;
      // An oscillator can be started only once, so every tone gets a new one.
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'square';
      oscillator.frequency.value = FREQUENCY_HZ;
      gain.gain.value = VOLUME;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      playing = { oscillator, gain };
    },
    stop,
    close() {
      stop();
      void context.close();
    },
  };
}
