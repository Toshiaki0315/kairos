import type { RosClient } from '../ros/types';
import { useNumberParameter } from './useNumberParameter';

export interface ImperfectionSlidersProps {
  client: RosClient;
  /** The device's node, e.g. /ultrasonics/front. */
  node: string;
  /** What the card calls the device, e.g. 超音波距離センサー front. */
  device: string;
  connected: boolean;
  onError: (message: string) => void;
}

interface ParameterSliderProps extends ImperfectionSlidersProps {
  label: string;
  parameter: string;
  title: string;
  /** In what the slider shows. */
  max: number;
  step: number;
  /** How many of what the slider shows make one of what the node takes, e.g. 100 for cm and m. */
  scale?: number;
  /** Says a value; 0, the default, switches the parameter off and has a word of its own. */
  describe: (value: number) => string;
}

function ParameterSlider({ client, node, device, connected, onError, label, parameter, title, max, step, scale = 1, describe }: ParameterSliderProps) {
  const [value, setValue] = useNumberParameter(client, node, parameter, 0, connected, onError);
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
        onChange={(e) => setValue(Number(e.target.value) / scale)}
      />
      <span className="value">{describe(shown)}</span>
    </label>
  );
}

/** What sets a sensor apart from an ideal one: how late its readings come and how much they vary. */
export function SensorImperfections(props: ImperfectionSlidersProps) {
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
