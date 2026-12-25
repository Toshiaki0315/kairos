import { errorMessage } from '../emulator/errors';
import { LatestValueSender } from '../emulator/LatestValueSender';
import { WORLD_NODE } from '../ros/devices';
import { ServiceConnectionLostError, type RosClient } from '../ros/types';
import { formatPillar, parsePillars, type Pillar } from './drivingWorld';

const PARAMETER = 'pillars';

/**
 * Keeps the pillars shown and those of /world the same, both ways. A change shows at once; what
 * was read before it, or while it was on its way, is old and does not put it back.
 */
export class PillarSync {
  private edits = 0;
  private sending = false;
  private readonly sender: LatestValueSender<string[]>;

  constructor(
    private readonly client: RosClient,
    private readonly show: (pillars: Pillar[] | null) => void,
    private readonly onError: (message: string) => void,
  ) {
    this.sender = new LatestValueSender((texts) => this.send(texts));
  }

  async read(): Promise<void> {
    if (this.sending) return;
    const before = this.edits;
    // A world that is just starting or ending may not answer; the next reading will tell.
    const value = await this.client.getParameter(WORLD_NODE, PARAMETER).catch(() => undefined);
    if (value !== undefined && before === this.edits) this.show(parsePillars(value));
  }

  /** Until the next reading nothing is known, also not from one that is on its way. */
  forget(): void {
    this.edits += 1;
    this.show(null);
  }

  change(pillars: Pillar[]): void {
    this.edits += 1;
    this.show(pillars);
    this.sender.push(pillars.map(formatPillar));
  }

  private async send(texts: string[]): Promise<void> {
    this.sending = true;
    let refused: unknown;
    try {
      await this.client.setParameter(WORLD_NODE, PARAMETER, texts);
    } catch (e) {
      refused = e;
    } finally {
      this.sending = false;
    }
    if (refused === undefined) return;
    this.onError(errorMessage(refused));
    // The sender then drops what waited; they are read again once connected.
    if (refused instanceof ServiceConnectionLostError) throw refused;
    await this.read();
  }
}
