import { describe, expect, it } from 'vitest';
import { createWebAudioBeeper } from './beeper';

/** Records what the beeper does with the Web Audio API. */
function fakeAudio() {
  const log: string[] = [];
  class FakeAudioContext {
    destination = 'speakers';
    createOscillator() {
      return {
        type: '',
        frequency: { value: 0 },
        connect: (to: unknown) => (log.push('oscillator -> gain'), to),
        start: () => void log.push('start'),
        stop: () => void log.push('stop'),
        disconnect: () => void log.push('oscillator disconnected'),
      };
    }
    createGain() {
      return {
        gain: { value: 1 },
        connect: (to: unknown) => (log.push(`gain -> ${String(to)}`), to),
        disconnect: () => void log.push('gain disconnected'),
      };
    }
    close() {
      log.push('closed');
      return Promise.resolve();
    }
  }
  return { log, AudioContextClass: FakeAudioContext as unknown as typeof AudioContext };
}

describe('createWebAudioBeeper', () => {
  it('plays a tone through the speakers from start until stop', () => {
    const { log, AudioContextClass } = fakeAudio();
    const beeper = createWebAudioBeeper(AudioContextClass)!;

    beeper.start();
    expect(log).toEqual(['oscillator -> gain', 'gain -> speakers', 'start']);

    beeper.stop();
    expect(log.slice(3)).toEqual(['stop', 'oscillator disconnected', 'gain disconnected']);
  });

  it('keeps one tone when started twice, and ignores a stop while silent', () => {
    const { log, AudioContextClass } = fakeAudio();
    const beeper = createWebAudioBeeper(AudioContextClass)!;

    beeper.stop();
    beeper.start();
    beeper.start();

    expect(log.filter((entry) => entry === 'start')).toHaveLength(1);
  });

  it('can sound again after it was stopped', () => {
    const { log, AudioContextClass } = fakeAudio();
    const beeper = createWebAudioBeeper(AudioContextClass)!;

    beeper.start();
    beeper.stop();
    beeper.start();

    expect(log.filter((entry) => entry === 'start')).toHaveLength(2);
  });

  it('stops the tone and releases the audio device when closed', () => {
    const { log, AudioContextClass } = fakeAudio();
    const beeper = createWebAudioBeeper(AudioContextClass)!;
    beeper.start();

    beeper.close();

    expect(log).toContain('stop');
    expect(log.at(-1)).toBe('closed');
  });

  it('is not available where there is no Web Audio', () => {
    expect(createWebAudioBeeper(undefined)).toBeNull();
  });

  it('is not available when the audio device cannot be opened', () => {
    class Broken {
      constructor() {
        throw new Error('no audio device');
      }
    }

    expect(createWebAudioBeeper(Broken as unknown as typeof AudioContext)).toBeNull();
  });
});
