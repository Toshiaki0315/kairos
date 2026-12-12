/**
 * A minimal rosbridge client for the E2E tests: it checks that the ROS 2 stack is up and puts
 * the devices back to the launch configuration between tests, without going through the GUI.
 */
export const ROSBRIDGE_URL = process.env.KAIROS_ROSBRIDGE_URL ?? 'ws://localhost:9090';

/** The devices kairos.launch.py starts. */
export const INITIAL_DEVICES = {
  sensors: ['front'],
  motors: ['main'],
  controllers: ['safety_controller'],
} as const;

interface DeviceList {
  sensors: string[];
  motors: string[];
  controllers: string[];
  switches: string[];
  leds: string[];
  thermometers: string[];
  converters: string[];
  servos: string[];
  buzzers: string[];
  light_sensors: string[];
  ultrasonics: string[];
  color_sensors: string[];
  imus: string[];
  lidars: string[];
  gps: string[];
  steppers: string[];
  bldc_motors: string[];
  linear_actuators: string[];
  diff_drives: string[];
  worlds: string[];
}

interface DeviceResponse {
  success: boolean;
  message: string;
}

export class Rosbridge {
  private nextId = 0;
  private readonly pending = new Map<string, (message: { result: boolean; values: unknown }) => void>();

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.op === 'service_response') this.pending.get(message.id)?.(message);
    });
  }

  static async connect(url = ROSBRIDGE_URL, timeoutMs = 5000): Promise<Rosbridge> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out connecting to ${url}`)), timeoutMs);
      socket.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`cannot connect to ${url}`));
      });
    });
    return new Rosbridge(socket);
  }

  /**
   * Connects once the ROS 2 stack answers: rosbridge accepts the connection and
   * /device_manager/list_devices responds. Retries until `timeoutMs` has passed (0 = try once).
   */
  static async waitUntilReady(timeoutMs: number, url = ROSBRIDGE_URL, retryMs = 2000): Promise<Rosbridge> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      let rosbridge: Rosbridge | undefined;
      try {
        rosbridge = await Rosbridge.connect(url);
        await rosbridge.listDevices();
        return rosbridge;
      } catch (error) {
        rosbridge?.close();
        if (Date.now() + retryMs > deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, retryMs));
      }
    }
  }

  callService<T>(service: string, type: string, args: object = {}, timeoutMs = 10000): Promise<T> {
    const id = `e2e_${++this.nextId}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${service} did not answer within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, (message) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (message.result) resolve(message.values as T);
        else reject(new Error(`${service} failed: ${JSON.stringify(message.values)}`));
      });
      this.socket.send(JSON.stringify({ op: 'call_service', id, service, type, args }));
    });
  }

  listDevices(): Promise<DeviceList> {
    return this.callService<DeviceList>('/device_manager/list_devices', 'kairos_interfaces/srv/ListDevices');
  }

  private async device(service: 'add_device' | 'remove_device', kind: string, name: string): Promise<void> {
    const type = service === 'add_device' ? 'kairos_interfaces/srv/AddDevice' : 'kairos_interfaces/srv/RemoveDevice';
    const response = await this.callService<DeviceResponse>(`/device_manager/${service}`, type, { kind, name });
    if (!response.success) throw new Error(`${service} ${kind} ${name}: ${response.message}`);
  }

  /**
   * Restarts every device from the launch configuration. Removing and adding a device again
   * also resets its parameters (distance, topic, threshold, extra wiring) to their defaults.
   */
  async resetDevices(): Promise<void> {
    const current = await this.listDevices();
    const groups = [
      ['sensor', current.sensors],
      ['motor', current.motors],
      ['switch', current.switches],
      ['led', current.leds],
      ['thermometer', current.thermometers],
      ['light_sensor', current.light_sensors],
      ['converter', current.converters],
      ['servo', current.servos],
      ['buzzer', current.buzzers],
      ['ultrasonic', current.ultrasonics],
      ['color_sensor', current.color_sensors],
      ['imu', current.imus],
      ['lidar', current.lidars],
      ['gps', current.gps],
      ['stepper', current.steppers],
      ['bldc_motor', current.bldc_motors],
      ['linear_actuator', current.linear_actuators],
      ['diff_drive', current.diff_drives],
      ['controller', current.controllers],
      ['world', current.worlds],
    ] as const;
    for (const [kind, names] of groups) {
      for (const name of names) await this.device('remove_device', kind, name);
    }
    for (const name of INITIAL_DEVICES.sensors) await this.device('add_device', 'sensor', name);
    for (const name of INITIAL_DEVICES.motors) await this.device('add_device', 'motor', name);
    for (const name of INITIAL_DEVICES.controllers) await this.device('add_device', 'controller', name);
  }

  close(): void {
    this.socket.close();
  }
}
