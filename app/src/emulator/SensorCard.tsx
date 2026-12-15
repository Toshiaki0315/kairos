import { sensorTopic } from '../ros/devices';
import { ScalarSensorCard, type ScalarSensor, type ScalarSensorCardProps } from './ScalarSensorCard';

const DISTANCE: ScalarSensor = {
  kind: 'sensor',
  label: '距離センサー',
  topic: sensorTopic,
  parameter: 'distance',
  quantity: '距離',
  unit: 'cm',
  min: 0,
  max: 100,
  step: 1,
  initial: 50,
  readingDigits: 1,
};

export type SensorCardProps = ScalarSensorCardProps;

/** Slider and reading of one virtual distance sensor (/sensors/<name>). */
export function SensorCard(props: SensorCardProps) {
  return <ScalarSensorCard sensor={DISTANCE} {...props} />;
}
