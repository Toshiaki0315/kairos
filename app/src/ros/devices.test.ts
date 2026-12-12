import { describe, it, expect } from 'vitest';
import { FakeRosClient } from './testing/FakeRosClient';
import {
  addDevice,
  buzzerTopic,
  clearanceTopic,
  converterInputTopic,
  converterOutputTopic,
  deviceNode,
  devicesFromGraph,
  hasSafetyController,
  hasWorld,
  nodeOfDevice,
  safetyControllerInputs,
  safetyControllerOutputs,
  ledTopic,
  motorTopic,
  removeDevice,
  resolveTopic,
  servoTopic,
  servoPositionTopic,
  sensorTopic,
  switchTopic,
  thermometerTopic,
  lightSensorTopic,
  ultrasonicTopic,
  imuTopic,
  lidarTopic,
  gpsTopic,
  stepperTopic,
  stepperStateTopic,
  bldcMotorTopic,
  bldcMotorStateTopic,
  linearActuatorTopic,
  linearActuatorStateTopic,
  diffDriveTopic,
  ledLightTopic,
  colorSensorInputTopic,
  colorSensorOutputTopic,
  colorSensorNameTopic,
} from './devices';

describe('device names', () => {
  it('maps devices to their node and topic names', () => {
    expect(deviceNode('sensor', 'front')).toBe('/sensors/front');
    expect(deviceNode('motor', 'left')).toBe('/motors/left');
    expect(sensorTopic('front')).toBe('/sensors/front/distance');
    expect(motorTopic('left')).toBe('/motors/left/cmd_vel');
    expect(deviceNode('switch', 'door')).toBe('/switches/door');
    expect(deviceNode('led', 'desk')).toBe('/leds/desk');
    expect(switchTopic('door')).toBe('/switches/door/pressed');
    expect(ledTopic('desk')).toBe('/leds/desk/on');
    expect(deviceNode('thermometer', 'room')).toBe('/thermometers/room');
    expect(deviceNode('converter', 'hot')).toBe('/converters/hot');
    expect(thermometerTopic('room')).toBe('/thermometers/room/temperature');
    expect(converterInputTopic('hot')).toBe('/converters/hot/input');
    expect(converterOutputTopic('hot')).toBe('/converters/hot/output');
    expect(deviceNode('light_sensor', 'window')).toBe('/light_sensors/window');
    expect(lightSensorTopic('window')).toBe('/light_sensors/window/illuminance');
    expect(deviceNode('ultrasonic', 'front')).toBe('/ultrasonics/front');
    expect(ultrasonicTopic('front')).toBe('/ultrasonics/front/range');
    expect(deviceNode('imu', 'body')).toBe('/imus/body');
    expect(imuTopic('body')).toBe('/imus/body/data');
    expect(deviceNode('lidar', 'top')).toBe('/lidars/top');
    expect(lidarTopic('top')).toBe('/lidars/top/scan');
    expect(deviceNode('gps', 'roof')).toBe('/gps/roof');
    expect(gpsTopic('roof')).toBe('/gps/roof/fix');
    expect(deviceNode('stepper', 'table')).toBe('/steppers/table');
    expect(stepperTopic('table')).toBe('/steppers/table/steps');
    expect(stepperStateTopic('table')).toBe('/steppers/table/joint_states');
    expect(deviceNode('bldc_motor', 'wheel')).toBe('/bldc_motors/wheel');
    expect(bldcMotorTopic('wheel')).toBe('/bldc_motors/wheel/command');
    expect(bldcMotorStateTopic('wheel')).toBe('/bldc_motors/wheel/joint_states');
    expect(deviceNode('linear_actuator', 'lift')).toBe('/linear_actuators/lift');
    expect(linearActuatorTopic('lift')).toBe('/linear_actuators/lift/command');
    expect(linearActuatorStateTopic('lift')).toBe('/linear_actuators/lift/joint_states');
    expect(deviceNode('diff_drive', 'rover')).toBe('/diff_drives/rover');
    expect(diffDriveTopic('rover', 'cmd_vel')).toBe('/diff_drives/rover/cmd_vel');
    expect(diffDriveTopic('rover', 'odom')).toBe('/diff_drives/rover/odom');
    expect(diffDriveTopic('rover', 'ground_truth')).toBe('/diff_drives/rover/ground_truth');
    expect(diffDriveTopic('rover', 'joint_states')).toBe('/diff_drives/rover/joint_states');
    expect(ledLightTopic('desk')).toBe('/leds/desk/light');
    expect(deviceNode('color_sensor', 'eye')).toBe('/color_sensors/eye');
    expect(colorSensorInputTopic('eye')).toBe('/color_sensors/eye/input');
    expect(colorSensorOutputTopic('eye')).toBe('/color_sensors/eye/color');
    expect(colorSensorNameTopic('eye')).toBe('/color_sensors/eye/name');
    expect(deviceNode('servo', 'arm')).toBe('/servos/arm');
    expect(deviceNode('buzzer', 'alarm')).toBe('/buzzers/alarm');
    expect(servoTopic('arm')).toBe('/servos/arm/angle');
    expect(servoPositionTopic('arm')).toBe('/servos/arm/position');
    expect(buzzerTopic('alarm')).toBe('/buzzers/alarm/on');
  });

  it('finds sensors and motors among the node names of the graph', () => {
    const nodes = ['/safety_controller', '/sensors/rear', '/motors/right', '/sensors/front', '/motors/left', '/x/y'];
    expect(devicesFromGraph(nodes)).toEqual({
      sensors: ['front', 'rear'],
      motors: ['left', 'right'],
      switches: [],
      leds: [],
      thermometers: [],
      lightSensors: [],
      ultrasonics: [],
      imus: [],
      lidars: [],
      gps: [],
      steppers: [],
      bldcMotors: [],
      linearActuators: [],
      diffDrives: [],
      colorSensors: [],
      converters: [],
      servos: [],
      buzzers: [],
    });
  });

  it('finds switches and LEDs among the node names of the graph', () => {
    const nodes = ['/switches/door', '/leds/desk', '/leds/alarm', '/switches/a/b'];
    expect(devicesFromGraph(nodes)).toEqual({
      sensors: [],
      motors: [],
      switches: ['door'],
      leds: ['alarm', 'desk'],
      thermometers: [],
      lightSensors: [],
      ultrasonics: [],
      imus: [],
      lidars: [],
      gps: [],
      steppers: [],
      bldcMotors: [],
      linearActuators: [],
      diffDrives: [],
      colorSensors: [],
      converters: [],
      servos: [],
      buzzers: [],
    });
  });

  it('finds thermometers and converters among the node names of the graph', () => {
    const nodes = ['/thermometers/room', '/converters/hot', '/converters/cold'];
    expect(devicesFromGraph(nodes)).toMatchObject({ thermometers: ['room'], converters: ['cold', 'hot'] });
  });

  it('finds light sensors among the node names of the graph', () => {
    const nodes = ['/light_sensors/window', '/light_sensors/desk', '/sensors/front'];
    expect(devicesFromGraph(nodes)).toMatchObject({ lightSensors: ['desk', 'window'], sensors: ['front'] });
  });

  it('finds differential drive bases among the node names of the graph', () => {
    const nodes = ['/diff_drives/rover', '/diff_drives/cart', '/motors/main'];
    expect(devicesFromGraph(nodes)).toMatchObject({ diffDrives: ['cart', 'rover'], motors: ['main'] });
  });

  it('finds linear actuators among the node names of the graph', () => {
    const nodes = ['/linear_actuators/lift', '/linear_actuators/door', '/motors/main'];
    expect(devicesFromGraph(nodes)).toMatchObject({ linearActuators: ['door', 'lift'], motors: ['main'] });
  });

  it('finds BLDC motors among the node names of the graph', () => {
    const nodes = ['/bldc_motors/wheel', '/bldc_motors/fan', '/motors/main'];
    expect(devicesFromGraph(nodes)).toMatchObject({ bldcMotors: ['fan', 'wheel'], motors: ['main'] });
  });

  it('finds stepper motors among the node names of the graph', () => {
    const nodes = ['/steppers/table', '/steppers/arm', '/motors/main'];
    expect(devicesFromGraph(nodes)).toMatchObject({ steppers: ['arm', 'table'], motors: ['main'] });
  });

  it('finds GPS receivers among the node names of the graph', () => {
    const nodes = ['/gps/roof', '/gps/car', '/lidars/top'];
    expect(devicesFromGraph(nodes)).toMatchObject({ gps: ['car', 'roof'], lidars: ['top'] });
  });

  it('finds LiDARs among the node names of the graph', () => {
    const nodes = ['/lidars/top', '/lidars/rear', '/imus/body'];
    expect(devicesFromGraph(nodes)).toMatchObject({ lidars: ['rear', 'top'], imus: ['body'] });
  });

  it('finds IMUs among the node names of the graph', () => {
    const nodes = ['/imus/body', '/imus/arm', '/sensors/front'];
    expect(devicesFromGraph(nodes)).toMatchObject({ imus: ['arm', 'body'], sensors: ['front'] });
  });

  it('finds ultrasonic sensors among the node names of the graph', () => {
    const nodes = ['/ultrasonics/rear', '/ultrasonics/front', '/sensors/front'];
    expect(devicesFromGraph(nodes)).toMatchObject({ ultrasonics: ['front', 'rear'], sensors: ['front'] });
  });

  it('finds color sensors among the node names of the graph', () => {
    const nodes = ['/color_sensors/eye', '/color_sensors/arm', '/leds/desk'];
    expect(devicesFromGraph(nodes)).toMatchObject({ colorSensors: ['arm', 'eye'], leds: ['desk'] });
  });

  it('finds servos and buzzers among the node names of the graph', () => {
    const nodes = ['/servos/arm', '/buzzers/alarm', '/buzzers/bell'];
    expect(devicesFromGraph(nodes)).toMatchObject({ servos: ['arm'], buzzers: ['alarm', 'bell'] });
  });
});

describe('addDevice / removeDevice', () => {
  it('calls the device manager services', async () => {
    const client = new FakeRosClient();
    client.services.set('/device_manager/add_device', () => ({ success: true, message: 'added' }));
    client.services.set('/device_manager/remove_device', () => ({ success: true, message: 'removed' }));

    await addDevice(client, 'sensor', 'rear');
    await removeDevice(client, 'motor', 'left');

    expect(client.callService).toHaveBeenCalledWith('/device_manager/add_device', 'kairos_interfaces/srv/AddDevice', {
      kind: 'sensor',
      name: 'rear',
    });
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/remove_device',
      'kairos_interfaces/srv/RemoveDevice',
      { kind: 'motor', name: 'left' },
    );
  });

  it('rejects with the reason the device manager gives', async () => {
    const client = new FakeRosClient();
    client.services.set('/device_manager/add_device', () => ({ success: false, message: 'sensor "rear" already exists' }));

    await expect(addDevice(client, 'sensor', 'rear')).rejects.toThrow('sensor "rear" already exists');
  });
});

describe('hasSafetyController', () => {
  it('tells whether /safety_controller is in the graph', () => {
    expect(hasSafetyController(['/sensors/front', '/safety_controller'])).toBe(true);
    expect(hasSafetyController(['/sensors/front'])).toBe(false);
  });
});

describe('safetyControllerOutputs', () => {
  it('lists the topics /safety_controller publishes, or none when it is not running', () => {
    const nodes = [
      { name: '/sensors/front', publishing: ['/sensors/front/distance'] },
      { name: '/safety_controller', publishing: ['/motors/main/cmd_vel', '/diff_drives/base/cmd_vel'] },
    ];
    expect(safetyControllerOutputs(nodes)).toEqual(['/motors/main/cmd_vel', '/diff_drives/base/cmd_vel']);
    expect(safetyControllerOutputs(nodes.slice(0, 1))).toEqual([]);
  });
});

describe('safetyControllerInputs', () => {
  it('lists the distance and range topics /safety_controller reads, with their types', () => {
    const graph = {
      nodes: [
        { name: '/sensors/front', publishing: ['/sensors/front/distance'], subscribing: [] },
        {
          name: '/safety_controller',
          publishing: ['/motors/main/cmd_vel'],
          subscribing: ['/emergency_stop', '/sensors/front/distance', '/my_sonar'],
        },
      ],
      topics: [
        { name: '/emergency_stop', type: 'std_msgs/msg/Bool' },
        { name: '/my_sonar', type: 'sensor_msgs/msg/Range' },
        { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
      ],
    };
    expect(safetyControllerInputs(graph)).toEqual([
      { name: '/my_sonar', type: 'sensor_msgs/msg/Range' },
      { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
    ]);
    expect(safetyControllerInputs({ ...graph, nodes: graph.nodes.slice(0, 1) })).toEqual([]);
  });
});

describe('resolveTopic', () => {
  it('expands ~ to the node name and relative names to its namespace', () => {
    expect(resolveTopic('/sensors/front', '~/distance')).toBe('/sensors/front/distance');
    expect(resolveTopic('/sensors/front', '~')).toBe('/sensors/front');
    expect(resolveTopic('/sensors/front', 'raw')).toBe('/sensors/raw');
    expect(resolveTopic('/motors/main', '/custom/cmd')).toBe('/custom/cmd');
  });
});

describe('the driving world', () => {
  it('is the node /world', () => {
    expect(hasWorld(['/diff_drives/rover', '/world'])).toBe(true);
    expect(hasWorld(['/diff_drives/rover', '/worlds/a'])).toBe(false);
    expect(nodeOfDevice('world', 'world')).toBe('/world');
    expect(nodeOfDevice('controller', 'safety_controller')).toBe('/safety_controller');
    expect(nodeOfDevice('led', 'desk')).toBe('/leds/desk');
  });

  it('tells how near a base came on a topic of its own', () => {
    expect(clearanceTopic('rover')).toBe('/world/rover/clearance');
  });
});
