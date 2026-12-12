import type { RosClient } from './types';

/** What /device_manager can start and stop at runtime. */
export type DeviceKind =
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
  | 'imu'
  | 'lidar'
  | 'gps'
  | 'stepper'
  | 'bldc_motor'
  | 'linear_actuator'
  | 'diff_drive'
  | 'color_sensor'
  | 'controller'
  | 'world';
/** The kinds there can be several of, each with a name of its own. */
export type HardwareKind = Exclude<DeviceKind, 'controller' | 'world'>;

export const SAFETY_CONTROLLER_DEVICE = 'safety_controller';
/** The room the diff drives run in: there is one at most, and this is its only name. */
export const WORLD_DEVICE = 'world';
export const WORLD_NODE = `/${WORLD_DEVICE}`;

export interface DeviceNames {
  sensors: string[];
  motors: string[];
  switches: string[];
  leds: string[];
  thermometers: string[];
  lightSensors: string[];
  converters: string[];
  servos: string[];
  buzzers: string[];
  ultrasonics: string[];
  imus: string[];
  lidars: string[];
  gps: string[];
  steppers: string[];
  bldcMotors: string[];
  linearActuators: string[];
  diffDrives: string[];
  colorSensors: string[];
}

/** Which list of DeviceNames holds each kind, in the order the lists are declared. */
export const DEVICE_NAME_KEYS: Record<HardwareKind, keyof DeviceNames> = {
  sensor: 'sensors',
  motor: 'motors',
  switch: 'switches',
  led: 'leds',
  thermometer: 'thermometers',
  light_sensor: 'lightSensors',
  converter: 'converters',
  servo: 'servos',
  buzzer: 'buzzers',
  ultrasonic: 'ultrasonics',
  imu: 'imus',
  lidar: 'lidars',
  gps: 'gps',
  stepper: 'steppers',
  bldc_motor: 'bldcMotors',
  linear_actuator: 'linearActuators',
  diff_drive: 'diffDrives',
  color_sensor: 'colorSensors',
};

interface DeviceResponse {
  success: boolean;
  message: string;
}

const NAMESPACES: Record<HardwareKind, string> = {
  sensor: '/sensors',
  motor: '/motors',
  switch: '/switches',
  led: '/leds',
  thermometer: '/thermometers',
  light_sensor: '/light_sensors',
  converter: '/converters',
  servo: '/servos',
  buzzer: '/buzzers',
  ultrasonic: '/ultrasonics',
  imu: '/imus',
  lidar: '/lidars',
  gps: '/gps',
  stepper: '/steppers',
  bldc_motor: '/bldc_motors',
  linear_actuator: '/linear_actuators',
  diff_drive: '/diff_drives',
  color_sensor: '/color_sensors',
};

export function deviceNode(kind: HardwareKind, name: string): string {
  return `${NAMESPACES[kind]}/${name}`;
}

/** The node of any device, the safety controller and the driving world too. */
export function nodeOfDevice(kind: DeviceKind, name: string): string {
  return kind === 'controller' || kind === 'world' ? `/${name}` : deviceNode(kind, name);
}

export function sensorTopic(name: string): string {
  return `/sensors/${name}/distance`;
}

export function motorTopic(name: string): string {
  return `/motors/${name}/cmd_vel`;
}

/** Where a motor reports the speed it really turns at (it does not move when its input is remapped). */
export function motorSpeedTopic(name: string): string {
  return `/motors/${name}/speed`;
}

/** Where a switch publishes whether it is pressed (std_msgs/Bool). */
export function switchTopic(name: string): string {
  return `/switches/${name}/pressed`;
}

/** What an LED listens to (std_msgs/Bool): lit while true. */
export function ledTopic(name: string): string {
  return `/leds/${name}/on`;
}

/** Where an LED sends the light it gives off (std_msgs/ColorRGBA): its color while on, black while off. */
export function ledLightTopic(name: string): string {
  return `/leds/${name}/light`;
}

/** What a color sensor reads (std_msgs/ColorRGBA) by default: nothing, until it is wired to a light. */
export function colorSensorInputTopic(name: string): string {
  return `/color_sensors/${name}/input`;
}

/** Where a color sensor sends the color it sees (std_msgs/ColorRGBA) by default. */
export function colorSensorOutputTopic(name: string): string {
  return `/color_sensors/${name}/color`;
}

/** Where a color sensor sends the name of the nearest color (std_msgs/String). */
export function colorSensorNameTopic(name: string): string {
  return `/color_sensors/${name}/name`;
}

/** Where a thermometer publishes its temperature in °C (std_msgs/Float32). */
export function thermometerTopic(name: string): string {
  return `/thermometers/${name}/temperature`;
}

/** Where a light sensor publishes its illuminance in lux (std_msgs/Float32). */
export function lightSensorTopic(name: string): string {
  return `/light_sensors/${name}/illuminance`;
}

/** Where an ultrasonic sensor publishes what it measures (sensor_msgs/Range). */
export function ultrasonicTopic(name: string): string {
  return `/ultrasonics/${name}/range`;
}

/** Where an IMU publishes what it feels (sensor_msgs/Imu). */
export function imuTopic(name: string): string {
  return `/imus/${name}/data`;
}

/** Where a LiDAR publishes its scans (sensor_msgs/LaserScan). */
export function lidarTopic(name: string): string {
  return `/lidars/${name}/scan`;
}

/** Where a GPS receiver publishes its position (sensor_msgs/NavSatFix). */
export function gpsTopic(name: string): string {
  return `/gps/${name}/fix`;
}

/** What a stepper motor listens to: how many steps to turn (std_msgs/Int32). */
export function stepperTopic(name: string): string {
  return `/steppers/${name}/steps`;
}

/** Where a stepper motor says the angle it has counted to (sensor_msgs/JointState). It does not move on a remap. */
export function stepperStateTopic(name: string): string {
  return `/steppers/${name}/joint_states`;
}

/** What a BLDC motor is told: the velocity to turn at, in rad/s (std_msgs/Float64). */
export function bldcMotorTopic(name: string): string {
  return `/bldc_motors/${name}/command`;
}

/** Where a BLDC motor says how fast it measures itself turning (sensor_msgs/JointState). It does not move on a remap. */
export function bldcMotorStateTopic(name: string): string {
  return `/bldc_motors/${name}/joint_states`;
}

/** What a linear actuator is told: where to put its rod, in metres (std_msgs/Float64). */
export function linearActuatorTopic(name: string): string {
  return `/linear_actuators/${name}/command`;
}

/** Where a linear actuator says where its rod is (sensor_msgs/JointState). It does not move on a remap. */
export function linearActuatorStateTopic(name: string): string {
  return `/linear_actuators/${name}/joint_states`;
}

/**
 * The topics of a differential drive base: cmd_vel (geometry_msgs/Twist) it is driven by, and
 * odom and ground_truth (nav_msgs/Odometry) and joint_states (its wheels) that it sends.
 */
export function diffDriveTopic(name: string, topic: 'cmd_vel' | 'odom' | 'ground_truth' | 'joint_states'): string {
  return `/diff_drives/${name}/${topic}`;
}

/** Where the driving world says how near a base came to a wall or a pillar, in metres (std_msgs/Float32). */
export function clearanceTopic(base: string): string {
  return `${WORLD_NODE}/${base}/clearance`;
}

/** What a converter reads (std_msgs/Float32) by default. */
export function converterInputTopic(name: string): string {
  return `/converters/${name}/input`;
}

/** Where a converter writes true or false (std_msgs/Bool) by default. */
export function converterOutputTopic(name: string): string {
  return `/converters/${name}/output`;
}

/** The angle a servo turns to, in degrees (std_msgs/Float32). */
export function servoTopic(name: string): string {
  return `/servos/${name}/angle`;
}

/** Where a servo reports the angle its arm is really at (it does not move when its input is remapped). */
export function servoPositionTopic(name: string): string {
  return `/servos/${name}/position`;
}

/** What a buzzer listens to (std_msgs/Bool): it sounds while true. */
export function buzzerTopic(name: string): string {
  return `/buzzers/${name}/on`;
}

/** Picks the device nodes (/sensors/<name>, /motors/<name>, ...) out of the node names in the ROS graph. */
export function devicesFromGraph(nodeNames: readonly string[]): DeviceNames {
  const pick = (prefix: string) =>
    nodeNames
      .map((node) => new RegExp(`^${prefix}/([^/]+)$`).exec(node)?.[1])
      .filter((name): name is string => name !== undefined)
      .sort();
  return {
    sensors: pick('/sensors'),
    motors: pick('/motors'),
    switches: pick('/switches'),
    leds: pick('/leds'),
    thermometers: pick('/thermometers'),
    lightSensors: pick('/light_sensors'),
    converters: pick('/converters'),
    servos: pick('/servos'),
    buzzers: pick('/buzzers'),
    ultrasonics: pick('/ultrasonics'),
    imus: pick('/imus'),
    lidars: pick('/lidars'),
    gps: pick('/gps'),
    steppers: pick('/steppers'),
    bldcMotors: pick('/bldc_motors'),
    linearActuators: pick('/linear_actuators'),
    diffDrives: pick('/diff_drives'),
    colorSensors: pick('/color_sensors'),
  };
}

export function hasSafetyController(nodeNames: string[]): boolean {
  return nodeNames.includes(`/${SAFETY_CONTROLLER_DEVICE}`);
}

export function hasWorld(nodeNames: readonly string[]): boolean {
  return nodeNames.includes(WORLD_NODE);
}

/** The topics /safety_controller publishes: every motor and diff drive it is driving. */
export function safetyControllerOutputs(nodes: { name: string; publishing: string[] }[]): string[] {
  return nodes.find((node) => node.name === `/${SAFETY_CONTROLLER_DEVICE}`)?.publishing ?? [];
}

const SENSOR_TYPES = new Set(['std_msgs/msg/Float32', 'sensor_msgs/msg/Range']);

/** The distance (Float32) and range (Range) topics /safety_controller reads, with their types, by name. */
export function safetyControllerInputs(graph: {
  nodes: { name: string; subscribing: string[] }[];
  topics: { name: string; type: string }[];
}): { name: string; type: string }[] {
  const reads = graph.nodes.find((node) => node.name === `/${SAFETY_CONTROLLER_DEVICE}`)?.subscribing ?? [];
  return graph.topics
    .filter((topic) => reads.includes(topic.name) && SENSOR_TYPES.has(topic.type))
    .map(({ name, type }) => ({ name, type }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Full name of a topic as ROS resolves it for `node`: '~' is the node, relative names its namespace. */
export function resolveTopic(node: string, topic: string): string {
  if (topic === '~') return node;
  if (topic.startsWith('~/')) return `${node}${topic.slice(1)}`;
  if (topic.startsWith('/')) return topic;
  return `${node.slice(0, node.lastIndexOf('/'))}/${topic}`;
}

async function callDeviceManager(client: RosClient, service: string, type: string, kind: DeviceKind, name: string) {
  const response = await client.callService<DeviceResponse>(`/device_manager/${service}`, type, { kind, name });
  if (!response.success) throw new Error(response.message);
}

export function addDevice(client: RosClient, kind: DeviceKind, name: string): Promise<void> {
  return callDeviceManager(client, 'add_device', 'kairos_interfaces/srv/AddDevice', kind, name);
}

export function removeDevice(client: RosClient, kind: DeviceKind, name: string): Promise<void> {
  return callDeviceManager(client, 'remove_device', 'kairos_interfaces/srv/RemoveDevice', kind, name);
}
