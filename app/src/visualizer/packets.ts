/** A message travelling along an edge, rendered as a moving dot. */
export interface Packet {
  id: number;
  createdAt: number;
}

export function prunePackets(packets: Packet[], now: number, ttlMs: number): Packet[] {
  const alive = packets.filter((p) => now - p.createdAt < ttlMs);
  return alive.length === packets.length ? packets : alive;
}

export function addPacket(packets: Packet[], packet: Packet, options: { ttlMs: number; max: number }): Packet[] {
  return [...prunePackets(packets, packet.createdAt, options.ttlMs), packet].slice(-options.max);
}
