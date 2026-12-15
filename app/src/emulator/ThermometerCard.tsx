import { thermometerTopic } from '../ros/devices';
import { ScalarSensorCard, type ScalarSensor, type ScalarSensorCardProps } from './ScalarSensorCard';

const TEMPERATURE: ScalarSensor = {
  kind: 'thermometer',
  label: '温度センサー',
  topic: thermometerTopic,
  parameter: 'temperature',
  quantity: '温度',
  unit: '°C',
  min: -20,
  max: 60,
  step: 1,
  initial: 20,
  readingDigits: 1,
};

export type ThermometerCardProps = ScalarSensorCardProps;

/** Slider and reading of one virtual thermometer (/thermometers/<name>). */
export function ThermometerCard(props: ThermometerCardProps) {
  return <ScalarSensorCard sensor={TEMPERATURE} {...props} />;
}
