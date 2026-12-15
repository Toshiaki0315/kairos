import { lightSensorTopic } from '../ros/devices';
import { ScalarSensorCard, type ScalarSensor, type ScalarSensorCardProps } from './ScalarSensorCard';

const ILLUMINANCE: ScalarSensor = {
  kind: 'light_sensor',
  label: '照度センサー',
  topic: lightSensorTopic,
  parameter: 'illuminance',
  quantity: '明るさ',
  unit: 'lx',
  min: 0,
  max: 1000,
  step: 10,
  initial: 500,
  readingDigits: 0,
};

export type LightSensorCardProps = ScalarSensorCardProps;

/** Slider and reading of one virtual light sensor (/light_sensors/<name>), in lux. */
export function LightSensorCard(props: LightSensorCardProps) {
  return <ScalarSensorCard sensor={ILLUMINANCE} {...props} />;
}
