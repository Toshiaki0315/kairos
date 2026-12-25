import { useEffect, useState } from 'react';
import { COLOR_LABELS, isColorName, OBJECT_COLORS, rgbCss, type ColorName } from '../ros/colors';
import { colorSensorInputTopic, colorSensorNameTopic, colorSensorOutputTopic, deviceNode } from '../ros/devices';
import { MessageTypes, type ColorRGBAMessage, type StringMessage } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useStringParameter } from './useStringParameter';

export interface ColorSensorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/**
 * One virtual color sensor (/color_sensors/<name>). It sees the object in front of it, whose
 * color is picked here, or the light its input is wired to (an LED's /leds/<name>/light).
 * Shows the std_msgs/ColorRGBA it sends and the name of the nearest color.
 */
export function ColorSensorCard({ client, name, connected, onError, onRemove }: ColorSensorCardProps) {
  const node = deviceNode('color_sensor', name);
  const device = `カラーセンサー ${name}`;
  const [inputTopic, remapInput] = useDeviceTopic(client, node, colorSensorInputTopic(name), connected, onError);
  const [outputTopic, remapOutput] = useDeviceTopic(
    client,
    node,
    colorSensorOutputTopic(name),
    connected,
    onError,
    'output_topic',
  );
  const nameTopic = colorSensorNameTopic(name);
  const [objectColor, setObjectColor] = useStringParameter<ColorName>(
    client,
    node,
    'color',
    'white',
    isColorName,
    connected,
    onError,
  );
  // A color belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; color: ColorRGBAMessage } | null>(null);
  const measured = reading?.topic === outputTopic ? reading.color : null;
  const [colorName, setColorName] = useState<string | null>(null);

  useEffect(
    () =>
      client.subscribe<ColorRGBAMessage>(outputTopic, MessageTypes.colorRGBA, (color) =>
        setReading({ topic: outputTopic, color }),
      ),
    [client, outputTopic],
  );
  useEffect(
    () => client.subscribe<StringMessage>(nameTopic, MessageTypes.string, (message) => setColorName(message.data)),
    [client, nameTopic],
  );

  const label = colorName === null ? '—' : `${isColorName(colorName) ? COLOR_LABELS[colorName] : colorName}（${colorName}）`;

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          カラーセンサー <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        前にある物の色
        <select
          aria-label={`${device} の前にある物の色`}
          value={objectColor}
          disabled={!connected}
          onChange={(e) => void setObjectColor(e.target.value as ColorName)}
        >
          {OBJECT_COLORS.map((c) => (
            <option key={c} value={c}>
              {COLOR_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      <p className="reading color-reading">
        受信した色:{' '}
        <span
          className="color-swatch"
          aria-hidden="true"
          style={{ background: measured === null ? 'transparent' : rgbCss({ r: orNaN(measured.r), g: orNaN(measured.g), b: orNaN(measured.b) }) }}
        />
        <strong data-testid={`measured-color-${name}`}>{measured === null ? '—' : label}</strong>
      </p>
      {measured && (
        <p className="reading range-how" data-testid={`measured-rgb-${name}`}>
          r {fixed(measured.r, 2)}・g {fixed(measured.g, 2)}・b {fixed(measured.b, 2)}（std_msgs/ColorRGBA）
        </p>
      )}
      <p className="device-note">
        入力トピックに光（std_msgs/ColorRGBA）が届いている間は、前にある物ではなく、その光の色を測る。LED の光は{' '}
        <code>/leds/&lt;名前&gt;/light</code>。色の名前は <code>{nameTopic}</code> に送る。
      </p>
      <RemapEditor
        device={device}
        role="入力トピック"
        topic={inputTopic}
        connected={connected}
        onApply={remapInput}
        changeLabel={`${device} の入力トピックを変更`}
      />
      <RemapEditor
        device={device}
        role="出力トピック"
        topic={outputTopic}
        connected={connected}
        onApply={remapOutput}
        changeLabel={`${device} の出力トピックを変更`}
      />
    </section>
  );
}
