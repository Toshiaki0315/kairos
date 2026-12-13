import type { CommandRunner } from '../container/types';
import { REPLAY_PREFIX, type Recording } from '../ipc';
import type { CommandLineRunner } from '../nodes/PythonNodeRunner';

export interface BagsOptions {
  /** Runs `ros2 bag` (a ContainerConsole of its own). */
  console: CommandLineRunner;
  runner: CommandRunner;
  /** Absolute path to docker-compose.yml for the ROS 2 backend. */
  composePath: string;
  /** Environment for docker: PATH with Homebrew and DOCKER_HOST for Colima. */
  env: () => Promise<NodeJS.ProcessEnv>;
  now?: () => Date;
}

/** The volume in docker-compose.yml. */
const FOLDER = '/bags';
/** A recording that was forgotten must not fill the disk. */
export const MAX_RECORDING_S = 600;
/** The exit code of `timeout` when the time was up. */
const TIME_UP = 124;
/** How long `ros2 bag` gets to write the rest and close the file, before it is killed. */
export const STOP_GRACE_MS = 5000;
const COMMAND_TIMEOUT_MS = 10_000;
/** It travels as one argument of a command; what the app writes is far shorter. */
const MAX_NOTE_CHARS = 8 * 1024;

/** Also a folder name and part of a command line. */
const ID = /^run-\d{8}-\d{6}$/;
const TOPIC = /^(\/[A-Za-z_][A-Za-z0-9_]*)+$/;
/** The recorder finds most topics at once, so with this one it has those of the driving world. */
const LISTENING = /Subscribed to topic '\/diff_drives\/[^/']+\/ground_truth'/;

/** Prints what is in the folder as JSON, the newest first. One without metadata was cut off. */
const LIST_SCRIPT = `
import json, os, yaml
folder = '${FOLDER}'
found = []
for name in sorted(os.listdir(folder), reverse=True) if os.path.isdir(folder) else []:
    path = os.path.join(folder, name)
    if not os.path.isdir(path):
        continue
    bag = {'id': name, 'seconds': None, 'topics': [], 'note': '',
           'bytes': sum(e.stat().st_size for e in os.scandir(path) if e.is_file())}
    try:
        with open(os.path.join(path, 'metadata.yaml')) as file:
            info = yaml.safe_load(file)['rosbag2_bagfile_information']
        bag['topics'] = [t['topic_metadata']['name'] for t in info['topics_with_message_count'] if t['message_count'] > 0]
        bag['note'] = str((info.get('custom_data') or {}).get('note') or '')
        bag['seconds'] = info['duration']['nanoseconds'] / 1e9
    except (OSError, KeyError, TypeError, yaml.YAMLError):
        pass
    found.append(bag)
print(json.dumps(found))
`;

interface Current {
  id: string;
  /** Whether it is being recorded, not replayed. */
  isRecording: boolean;
  ended: Promise<void>;
  /** Set once it was asked to end. */
  stopping: Promise<void> | null;
}

const two = (value: number) => String(value).padStart(2, '0');
const idOf = (at: Date) =>
  `run-${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;

function decoded(note: string): string {
  try {
    return decodeURIComponent(note);
  } catch {
    return '';
  }
}

const lastLine = (output: string) => output.trim().split('\n').at(-1) ?? '';

/**
 * Records what the topics carry in the driving world with `ros2 bag`, and replays it under
 * /replay, beside what the bases do now. One of the two at a time.
 */
export class Bags {
  private readonly options: BagsOptions;
  private current: Current | null = null;

  constructor(options: BagsOptions) {
    this.options = options;
  }

  /** Resolves when the recording has ended; `onStarted` is called when it really began. */
  async record(note: string, onStarted: () => void): Promise<void> {
    this.claim();
    if (note.length > MAX_NOTE_CHARS) throw new Error('The note is too long.');
    const id = idOf((this.options.now ?? (() => new Date()))());
    // What is left of it is safe between single quotes, and has no "=" in it.
    const encoded = encodeURIComponent(note).replaceAll("'", '%27');
    let heard: string | null = '';
    await this.carryOut(
      { id, isRecording: true },
      `mkdir -p ${FOLDER} && exec timeout -s INT ${MAX_RECORDING_S} ros2 bag record --all-topics ` +
        `--exclude-regex '^${REPLAY_PREFIX}/' --exclude-topics /rosout /parameter_events /client_count /connected_clients ` +
        `--disable-keyboard-controls -o ${FOLDER}/${id} --custom-data 'note=${encoded}'`,
      (chunk) => {
        if (heard === null) return;
        heard += chunk;
        if (!LISTENING.test(heard)) return;
        heard = null;
        onStarted();
      },
    );
  }

  /** Resolves when the replay has ended. It starts paused; the window lets it go on when it hears its clock. */
  async play(id: string): Promise<void> {
    this.claim();
    const recording = (await this.list()).find((one) => one.id === id);
    if (!recording) throw new Error('There is no such recording.');
    const topics = recording.topics.filter((topic) => TOPIC.test(topic));
    if (topics.length === 0) throw new Error('There is nothing to replay in this recording.');
    // Something else may have begun while the list was read.
    this.claim();
    await this.carryOut(
      { id, isRecording: false },
      `exec ros2 bag play ${FOLDER}/${id} --disable-keyboard-controls --start-paused --clock 10 --topics ${topics.join(' ')} ` +
        `--remap ${['/clock', ...topics].map((topic) => `${topic}:=${REPLAY_PREFIX}${topic}`).join(' ')}`,
    );
  }

  /**
   * Ends the recording or the replay, and resolves when it did. Asked again meanwhile, as when the
   * window is reloaded or the app quits, it only waits: the console kills at the second call, and
   * a recording that is killed while it is being closed is lost.
   */
  async stop(): Promise<void> {
    const current = this.current;
    if (!current) return;
    current.stopping ??= this.end(current);
    await current.stopping;
  }

  /** The recordings there are, the newest first, without the one being made; one being replayed is there. */
  async list(): Promise<Recording[]> {
    // A window that was reloaded right after the stop asks while the file is still being closed.
    await this.current?.stopping;
    const { stdout } = await this.exec('python3', '-c', LIST_SCRIPT);
    return (JSON.parse(stdout) as Recording[])
      .filter(({ id }) => ID.test(id) && !(this.current?.isRecording && id === this.current.id))
      .map((recording) => ({ ...recording, note: decoded(recording.note) }));
  }

  async remove(id: string): Promise<void> {
    if (!ID.test(id)) throw new Error('There is no such recording.');
    if (this.current?.id === id) throw new Error('This recording is still going on.');
    await this.exec('rm', '-rf', '--', `${FOLDER}/${id}`);
  }

  private async end(current: Current): Promise<void> {
    await this.options.console.stop();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), STOP_GRACE_MS);
    });
    const isLate = await Promise.race([current.ended.then(() => false), late]);
    clearTimeout(timer);
    if (!isLate) return;
    await this.options.console.stop();
    await current.ended;
  }

  private claim(): void {
    if (this.current) throw new Error('A recording or a replay is already going on.');
  }

  private async carryOut(what: Pick<Current, 'id' | 'isRecording'>, line: string, onOutput?: (chunk: string) => void): Promise<void> {
    let output = '';
    const run = this.options.console.run(line, (chunk) => {
      output = (output + chunk).slice(-4000);
      onOutput?.(chunk);
    });
    const current: Current = { ...what, stopping: null, ended: run.then(() => undefined, () => undefined) };
    this.current = current;
    try {
      const { exitCode } = await run;
      if (exitCode !== 0 && exitCode !== TIME_UP && current.stopping === null) {
        throw new Error(lastLine(output) || `ros2 bag ended with exit code ${exitCode}`);
      }
    } finally {
      this.current = null;
    }
  }

  private async exec(...command: string[]) {
    const args = ['compose', '-f', this.options.composePath, 'exec', '-T', 'ros2', ...command];
    return this.options.runner.run('docker', args, await this.options.env(), { timeoutMs: COMMAND_TIMEOUT_MS });
  }
}
