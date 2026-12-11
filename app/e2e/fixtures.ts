import { _electron as electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Rosbridge } from './rosbridge';

const APP_DIR = path.resolve(__dirname, '..');

/** Shortcuts for the parts of the KaiRos window the tests look at. */
export class KaiRos {
  constructor(readonly page: Page) {}

  /** The graph canvas (React Flow). */
  get graph(): Locator {
    return this.page.locator('.graph');
  }

  motor(name: string): Locator {
    return this.page.getByRole('region', { name: `DC モーター ${name}`, exact: true });
  }

  motorMotion(name: string): Locator {
    return this.motor(name).getByTestId('motor-motion');
  }

  sensor(name: string): Locator {
    return this.page.getByRole('region', { name: `距離センサー ${name}`, exact: true });
  }

  switch(name: string): Locator {
    return this.page.getByRole('region', { name: `スイッチ ${name}`, exact: true });
  }

  led(name: string): Locator {
    return this.page.getByRole('region', { name: `LED ${name}`, exact: true });
  }

  thermometer(name: string): Locator {
    return this.page.getByRole('region', { name: `温度センサー ${name}`, exact: true });
  }

  ultrasonic(name: string): Locator {
    return this.page.getByRole('region', { name: `超音波距離センサー ${name}`, exact: true });
  }

  diffDrive(name: string): Locator {
    return this.page.getByRole('region', { name: `差動二輪 ${name}`, exact: true });
  }

  linearActuator(name: string): Locator {
    return this.page.getByRole('region', { name: `リニアアクチュエーター ${name}`, exact: true });
  }

  bldcMotor(name: string): Locator {
    return this.page.getByRole('region', { name: `BLDC モーター ${name}`, exact: true });
  }

  stepper(name: string): Locator {
    return this.page.getByRole('region', { name: `ステッピングモーター ${name}`, exact: true });
  }

  gps(name: string): Locator {
    return this.page.getByRole('region', { name: `GPS ${name}`, exact: true });
  }

  lidar(name: string): Locator {
    return this.page.getByRole('region', { name: `LiDAR ${name}`, exact: true });
  }

  imu(name: string): Locator {
    return this.page.getByRole('region', { name: `IMU ${name}`, exact: true });
  }

  colorSensor(name: string): Locator {
    return this.page.getByRole('region', { name: `カラーセンサー ${name}`, exact: true });
  }

  lightSensor(name: string): Locator {
    return this.page.getByRole('region', { name: `照度センサー ${name}`, exact: true });
  }

  converter(name: string): Locator {
    return this.page.getByRole('region', { name: `変換ノード ${name}`, exact: true });
  }

  servo(name: string): Locator {
    return this.page.getByRole('region', { name: `サーボ ${name}`, exact: true });
  }

  buzzer(name: string): Locator {
    return this.page.getByRole('region', { name: `ブザー ${name}`, exact: true });
  }

  /** Changes one topic of a device with its remap editor. */
  async remap(device: Locator, changeButton: string, topicLabel: string, topic: string): Promise<void> {
    await device.getByRole('button', { name: changeButton, exact: true }).click();
    await device.getByLabel(topicLabel, { exact: true }).fill(topic);
    await device.getByRole('button', { name: '適用', exact: true }).click();
    await expect(device.getByLabel(topicLabel, { exact: true })).toHaveCount(0);
  }

  /** Adds a device through the form at the top of the emulator. */
  async addDevice(
    kind:
      | 'sensor'
      | 'motor'
      | 'switch'
      | 'led'
      | 'thermometer'
      | 'light_sensor'
      | 'converter'
      | 'servo'
      | 'buzzer'
      | 'ultrasonic'
      | 'color_sensor'
      | 'imu'
      | 'lidar'
      | 'gps'
      | 'stepper'
      | 'bldc_motor'
      | 'linear_actuator'
      | 'diff_drive',
    name: string,
  ): Promise<void> {
    await this.label('種類').selectOption(kind);
    await this.label('名前').fill(name);
    await this.button('追加').click();
    // The form clears the name once the device manager has added it; typing before that would be lost.
    await expect(this.label('名前')).toHaveValue('');
  }

  get controller(): Locator {
    return this.page.getByRole('region', { name: '安全制御', exact: true });
  }

  label(name: string): Locator {
    return this.page.getByLabel(name, { exact: true });
  }

  button(name: string): Locator {
    return this.page.getByRole('button', { name, exact: true });
  }

  /** Sets a range slider, which Playwright's fill() does not support. */
  async setRange(label: string, value: number): Promise<void> {
    await this.label(label).evaluate((el, v) => {
      const input = el as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(v));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  }

  async openInjector(): Promise<void> {
    await this.openTab('トピック送信');
  }

  /** Opens a workbench tab and returns its panel. */
  async openTab(name: string): Promise<Locator> {
    await this.page.getByRole('tab', { name, exact: true }).click();
    return this.page.getByRole('tabpanel', { name, exact: true });
  }

  /** The mission panel shown in mission mode. */
  get missions(): Locator {
    return this.page.getByRole('region', { name: 'ミッション', exact: true });
  }

  /** The mission being shown in the mission panel. */
  get mission(): Locator {
    return this.missions.getByRole('region', { name: '選択中のミッション' });
  }

  /** Switches to mission mode with no missions completed. */
  async openMissions(): Promise<void> {
    await this.page.evaluate(() => localStorage.clear());
    await this.button('Sandbox / 自由実験モード').click();
    await expect(this.missions).toContainText(/達成 0 \/ \d+/);
  }

  async selectMission(title: string): Promise<void> {
    const picker = this.missions.getByRole('combobox', { name: 'ミッションを選ぶ' });
    const value = await picker.getByRole('option', { name: new RegExp(`^\\d+\\. ${title}`) }).getAttribute('value');
    await picker.selectOption(value!);
  }

  /** Waits for the launch configuration: rosbridge connected and the motor cruising. */
  async waitUntilReady(): Promise<void> {
    await expect(this.motorMotion('main')).toHaveText('前進', { timeout: 30_000 });
    await expect(this.sensor('front')).toBeVisible();
    await expect(this.controller.getByLabel('しきい値')).toBeVisible();
  }
}

interface WorkerFixtures {
  electronApp: ElectronApplication;
  rosbridge: Rosbridge;
}

interface TestFixtures {
  kairos: KaiRos;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  rosbridge: [
    async ({}, use) => {
      const rosbridge = await Rosbridge.connect();
      await use(rosbridge);
      await rosbridge.resetDevices();
      rosbridge.close();
    },
    { scope: 'worker' },
  ],
  electronApp: [
    async ({}, use) => {
      // Chromium's sandbox needs privileges a Linux CI runner does not give (unprivileged user namespaces).
      const args = process.platform === 'linux' ? ['.', '--no-sandbox'] : ['.'];
      // A profile of its own: the tests start without saved missions or nodes, and leave the
      // ones of the person running them alone.
      const profile = await mkdtemp(path.join(os.tmpdir(), 'kairos-e2e-'));
      args.push(`--user-data-dir=${profile}`);
      // The tests share one ROS 2 stack, so the app must not stop it when it quits.
      const env = { ...process.env, KAIROS_KEEP_BACKEND_ON_QUIT: '1' } as Record<string, string>;
      const app = await electron.launch({ args, cwd: APP_DIR, env });
      await use(app);
      await app.close();
      await rm(profile, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],
  // Every test starts from the launch configuration and a freshly loaded window.
  kairos: async ({ electronApp, rosbridge }, use) => {
    await rosbridge.resetDevices();
    const page = await electronApp.firstWindow();
    // Nodes written in one test must not be there in the next.
    await page.evaluate(() => localStorage.removeItem('kairos.nodes.scripts'));
    await page.reload();
    const kairos = new KaiRos(page);
    await kairos.waitUntilReady();
    await use(kairos);
  },
});

export { expect };

/** Chooses an item of the application menu by its id, as the user would. */
export async function chooseMenuItem(electronApp: ElectronApplication, id: string): Promise<void> {
  await electronApp.evaluate(({ Menu }, itemId) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(itemId);
    if (!item) throw new Error(`no menu item ${itemId}`);
    item.click();
  }, id);
}
