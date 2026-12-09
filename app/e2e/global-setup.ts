import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROSBRIDGE_URL, Rosbridge } from './rosbridge';

/** Fails fast with a hint when the app is not built or the ROS 2 stack is not running. */
export default async function globalSetup(): Promise<void> {
  const appDir = path.resolve(__dirname, '..');
  for (const built of ['dist/index.html', 'dist-electron/main.js']) {
    if (!existsSync(path.join(appDir, built))) {
      throw new Error(`app/${built} is missing: build the app first (npm run build, or make e2e).`);
    }
  }
  // CI starts the stack just before the tests and gives it time to come up; locally it is already running.
  const waitMs = Number(process.env.KAIROS_STACK_TIMEOUT_MS ?? 0);
  let rosbridge: Rosbridge | undefined;
  try {
    rosbridge = await Rosbridge.waitUntilReady(waitMs);
  } catch (error) {
    throw new Error(
      `The ROS 2 stack is not reachable at ${ROSBRIDGE_URL} (${(error as Error).message}). ` +
        'Start it with: docker compose -f docker/docker-compose.yml up -d --build',
      { cause: error },
    );
  } finally {
    rosbridge?.close();
  }
}
