import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// @vitest-environment node

const compose = readFileSync(new URL('../../docker/docker-compose.yml', import.meta.url), 'utf8');

/** The entries of every `ports:` list in the compose file. */
function publishedPorts(text: string): string[] {
  const entries: string[] = [];
  let inPorts = false;
  for (const line of text.split('\n')) {
    if (/^\s*ports:\s*$/.test(line)) {
      inPorts = true;
      continue;
    }
    const entry = /^\s*-\s*["']?([^"'\s]+)["']?\s*$/.exec(line);
    if (inPorts && entry) entries.push(entry[1]);
    else if (line.trim() !== '' && !line.trim().startsWith('#')) inPorts = false;
  }
  return entries;
}

describe('docker-compose.yml', () => {
  it('publishes rosbridge, which has no authentication, on this Mac only', () => {
    // Without a host IP, Docker publishes the port on every interface, so another machine on the
    // network could send topics and call services. The app only connects to localhost.
    const ports = publishedPorts(compose);

    expect(ports).toContain('127.0.0.1:9090:9090');
    for (const port of ports) expect(port).toMatch(/^127\.0\.0\.1:/);
  });

  it('keeps the recordings in a volume, which outlives the container that is removed at each stop', () => {
    expect(compose).toMatch(/^ {4}volumes:\n(?: {6}#.*\n)* {6}- bags:\/bags$/m);
    expect(compose).toMatch(/^volumes:\n {2}bags:/m);
  });
});
