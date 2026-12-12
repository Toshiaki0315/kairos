import type { RosClient } from '../ros/types';
import { useNumberParameter } from './useNumberParameter';
import { useStringParameter } from './useStringParameter';

export interface ImperfectionSlidersProps {
  client: RosClient;
  /** The device's node, e.g. /ultrasonics/front. */
  node: string;
  /** What the card calls the device, e.g. 超音波距離センサー front. */
  device: string;
  connected: boolean;
  onError: (message: string) => void;
}

interface SliderProps {
  device: string;
  connected: boolean;
  label: string;
  title: string;
  /** In what the slider shows. */
  max: number;
  step: number;
  /** How many of what the slider shows make one of what the node takes, e.g. 100 for cm and m. */
  scale?: number;
  /** Says a value; 0, the default, has a word of its own. */
  describe: (value: number) => string;
}

/** A slider for a parameter that its owner reads and sets. */
function Slider({ device, connected, label, title, max, step, scale = 1, describe, value, onChange }: SliderProps & { value: number; onChange: (value: number) => void }) {
  const shown = value * scale;
  return (
    <label className="slider-row imperfection">
      <span className="slider-label">{label}</span>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={shown}
        disabled={!connected}
        aria-label={`${device} の${label}`}
        title={title}
        onChange={(e) => onChange(Number(e.target.value) / scale)}
      />
      <span className="value">{describe(shown)}</span>
    </label>
  );
}

function ParameterSlider({ client, node, parameter, onError, ...slider }: SliderProps & ImperfectionSlidersProps & { parameter: string }) {
  const [value, setValue] = useNumberParameter(client, node, parameter, 0, slider.connected, onError);
  return <Slider {...slider} value={value} onChange={setValue} />;
}

type DropoutReading = 'none' | 'clear';
const isDropoutReading = (value: unknown): value is DropoutReading => value === 'none' || value === 'clear';

/** How long the gaps are and what comes instead of a lost reading; only of use when some get lost. */
function DropoutDetails(props: ImperfectionSlidersProps) {
  const { client, node, device, connected, onError } = props;
  const [reading, setReading] = useStringParameter<DropoutReading>(client, node, 'dropout_reading', 'none', isDropoutReading, connected, onError);
  return (
    <>
      <ParameterSlider
        {...props}
        label="途切れる長さ"
        parameter="dropout_duration"
        title="1 回に途切れる長さ（dropout_duration）。長くすると途切れる回数が減り、失われる割合は変わらない"
        max={3}
        step={0.1}
        describe={(seconds) => (seconds === 0 ? '1 回分' : `${seconds.toFixed(1)} 秒`)}
      />
      <label className="slider-row imperfection">
        <span className="slider-label">失われた値</span>
        <select
          value={reading}
          disabled={!connected}
          aria-label={`${device} の失われた値`}
          title="失われた値の代わりに受け手が受け取るもの（dropout_reading）"
          onChange={(e) => void setReading(e.target.value as DropoutReading)}
        >
          <option value="none">届かない</option>
          <option value="clear">何もないと読む</option>
        </select>
      </label>
    </>
  );
}

/** What sets a sensor apart from an ideal one: how late its readings come, how much they vary, and how many get lost. */
export function SensorImperfections(props: ImperfectionSlidersProps) {
  const { client, node, device, connected, onError } = props;
  const [dropout, setDropout] = useNumberParameter(client, node, 'dropout', 0, connected, onError);
  return (
    <>
      <ParameterSlider
        {...props}
        label="遅れ"
        parameter="delay"
        title="測ってから届くまでの時間（delay）。header.stamp は測った時刻のまま"
        max={1}
        step={0.05}
        describe={(seconds) => (seconds === 0 ? 'なし' : `${seconds.toFixed(2)} 秒`)}
      />
      <ParameterSlider
        {...props}
        label="ノイズ"
        parameter="noise"
        title="測った距離のばらつき（noise）。標準偏差なので、約 3 回に 1 回はこれより大きくずれる"
        max={20}
        step={0.5}
        scale={100}
        describe={(cm) => (cm === 0 ? 'なし' : `±${cm.toFixed(1)} cm`)}
      />
      <Slider
        device={device}
        connected={connected}
        label="欠測"
        title="失われる値の割合（dropout）"
        max={100}
        step={1}
        scale={100}
        describe={(percent) => (percent === 0 ? 'なし' : `${Math.round(percent)}%`)}
        value={dropout}
        onChange={setDropout}
      />
      {dropout > 0 && <DropoutDetails {...props} />}
    </>
  );
}

/** How fast something that moves may change its speed, as anything with a mass has a limit. */
export function AccelerationLimit(props: ImperfectionSlidersProps) {
  return (
    <ParameterSlider
      {...props}
      label="加速の限界"
      parameter="max_acceleration"
      title="速さが 1 秒に変われる量（max_acceleration）。減速にも効く"
      max={5}
      step={0.1}
      describe={(limit) => (limit === 0 ? '制限なし' : `${limit.toFixed(1)} m/s²`)}
    />
  );
}
