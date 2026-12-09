import { MessageTypes } from '../ros/graph';
import type { RosGraph, RosGraphNode } from '../ros/rosGraph';

/**
 * Learning missions: small goals checked against what is really happening in ROS,
 * the graph (who publishes and subscribes what) and the messages on the devices' topics.
 */

export const EMERGENCY_STOP_TOPIC = '/emergency_stop';
const CONTROLLER = '/safety_controller';
/** The safety controller's default threshold (cm). */
const STOP_DISTANCE = 20;
/** Sensors and the controller publish at 10 Hz, so anything older has stopped arriving. */
const FRESH_MS = 1_000;

export interface Sample {
  message: unknown;
  receivedAt: number;
}

export interface MissionSnapshot {
  graph: RosGraph;
  /** The latest message received on each watched topic. */
  latest: ReadonlyMap<string, Sample>;
  now: number;
}

export interface Mission {
  id: string;
  title: string;
  /** What to achieve, as the learner sees it. */
  goal: string;
  /** The ROS idea the mission is about. */
  learn: string;
  hints: string[];
  isComplete: (snapshot: MissionSnapshot) => boolean;
}

type DeviceNamespace = 'sensors' | 'motors' | 'switches' | 'leds' | 'thermometers' | 'converters';

const isDevice = (n: RosGraphNode, namespace: DeviceNamespace) =>
  n.name.startsWith(`/${namespace}/`) && n.kind === 'device';

const devices = (graph: RosGraph, namespace: DeviceNamespace) => graph.nodes.filter((n) => isDevice(n, namespace));

const controller = (graph: RosGraph): RosGraphNode | undefined => graph.nodes.find((n) => n.name === CONTROLLER);

function freshMessage(s: MissionSnapshot, topic: string): unknown {
  const sample = s.latest.get(topic);
  return sample && s.now - sample.receivedAt <= FRESH_MS ? sample.message : undefined;
}

const asNumber = (value: unknown) => (typeof value === 'number' ? value : undefined);
/** std_msgs/msg/Float32 or Bool: { data }. */
const dataOf = (message: unknown) => (message as { data?: unknown } | undefined)?.data;
/** geometry_msgs/msg/Twist: { linear: { x } }. */
const linearXOf = (message: unknown) => (message as { linear?: { x?: unknown } } | undefined)?.linear?.x;

/** Fresh distances from every sensor, whatever topic it publishes on. */
function sensorReadings(s: MissionSnapshot): number[] {
  return devices(s.graph, 'sensors')
    .flatMap((n) => n.publishing)
    .map((topic) => asNumber(dataOf(freshMessage(s, topic))))
    .filter((d): d is number => d !== undefined);
}

/**
 * linear.x each motor is receiving right now; undefined for a motor that gets no commands.
 * `from` limits it to topics that one of those nodes publishes on.
 */
function motorSpeeds(s: MissionSnapshot, from?: (node: RosGraphNode) => boolean): (number | undefined)[] {
  const publishedByThem = new Set(s.graph.nodes.filter((n) => from?.(n) ?? true).flatMap((n) => n.publishing));
  return devices(s.graph, 'motors').map((n) => {
    const speeds = n.subscribing
      .filter((topic) => !from || publishedByThem.has(topic))
      .map((topic) => asNumber(linearXOf(freshMessage(s, topic))))
      .filter((x): x is number => x !== undefined);
    return speeds.length > 0 ? speeds[speeds.length - 1] : undefined;
  });
}

function everyMotorStopped(s: MissionSnapshot): boolean {
  const speeds = motorSpeeds(s);
  return speeds.length > 0 && speeds.every((x) => x === 0);
}

/** Whether some LED is lit right now through a topic that one of the `drivers` publishes on. */
function ledLitBy(s: MissionSnapshot, drivers: (node: RosGraphNode) => boolean): boolean {
  const driven = new Set(s.graph.nodes.filter(drivers).flatMap((n) => n.publishing));
  return devices(s.graph, 'leds').some((led) =>
    led.subscribing.some((topic) => driven.has(topic) && dataOf(freshMessage(s, topic)) === true),
  );
}

/** Converters that read what a thermometer publishes. */
function convertersReadingThermometers(graph: RosGraph): Set<string> {
  const temperatures = new Set(devices(graph, 'thermometers').flatMap((n) => n.publishing));
  return new Set(
    devices(graph, 'converters')
      .filter((n) => n.subscribing.some((topic) => temperatures.has(topic)))
      .map((n) => n.name),
  );
}

function emergencyStopOn(s: MissionSnapshot): boolean {
  // The controller keeps the last value it got, so an old `true` still holds the brake.
  return dataOf(s.latest.get(EMERGENCY_STOP_TOPIC)?.message) === true;
}

export const MISSIONS: readonly Mission[] = [
  {
    id: 'add-sensor',
    title: 'センサーを増やす',
    goal: '2 台目の距離センサーを追加して、安全制御がその値も読むようにする。',
    learn: 'ノードを足すだけで、安全制御が新しいトピックを自動で見つけて購読する（DDS の自動発見）。',
    hints: [
      'Emulator の上の欄で「センサー」を選び、名前（例: rear）を入れて「追加」を押す。',
      'グラフで、新しいセンサーのトピックから /safety_controller へ線が伸びるのを確かめる。',
    ],
    isComplete: (s) => {
      const listening = new Set(controller(s.graph)?.subscribing ?? []);
      const wired = devices(s.graph, 'sensors').filter((n) => n.publishing.some((t) => listening.has(t)));
      return wired.length >= 2;
    },
  },
  {
    id: 'obstacle-stop',
    title: '障害物の前で止める',
    goal: `センサーの距離を ${STOP_DISTANCE} cm 以下にして、安全制御にすべてのモーターを止めさせる。`,
    learn: 'センサーの値（Float32）が安全制御を通って、モーターへの指令（Twist）に変わる流れ。',
    hints: [
      '距離センサーのスライダーを左へ動かす。',
      '安全制御の「有効」のチェックが外れていると止まらない。',
      'グラフで /motors/main/cmd_vel をクリックすると、インスペクタで linear.x が 0 になったのが見える。',
    ],
    isComplete: (s) =>
      controller(s.graph) !== undefined &&
      sensorReadings(s).some((d) => d <= STOP_DISTANCE) &&
      everyMotorStopped(s),
  },
  {
    id: 'emergency-stop',
    title: '非常停止をかける',
    goal: `障害物がない（すべてのセンサーが ${STOP_DISTANCE} cm より遠い）のに、${EMERGENCY_STOP_TOPIC} でモーターを止める。`,
    learn: '別のノード（外付けのスイッチなど）から Bool を 1 つ送るだけで、制御の判断より優先してブレーキをかけられる。',
    hints: [
      `「トピック送信」タブで、トピック名に ${EMERGENCY_STOP_TOPIC}、型に std_msgs/msg/Bool を選ぶ。`,
      'data にチェックを入れて「単発送信」を押す。解除するときはチェックを外して送る。',
    ],
    isComplete: (s) => {
      const readings = sensorReadings(s);
      return (
        controller(s.graph) !== undefined &&
        emergencyStopOn(s) &&
        readings.length > 0 &&
        readings.every((d) => d > STOP_DISTANCE) &&
        everyMotorStopped(s)
      );
    },
  },
  {
    id: 'drive-without-controller',
    title: '制御ノードなしで動かす',
    goal: '安全制御を停止したあと、自分でモーターに指令を送って回す。',
    learn: 'モーターは誰が送ったかを気にせず、トピックに届いた指令に従う。指令が途切れると 0.5 秒で止まる（ウォッチドッグ）。',
    hints: [
      '安全制御カードの「停止（Kill）」を押すと、モーターは「信号なし」になる。',
      '「トピック送信」タブで /motors/main/cmd_vel を選び、linear.x を 0.3 などにする。',
      '「単発送信」ではすぐ止まってしまう。「連続送信」を使う。',
    ],
    // Right after the controller stops, its last commands are still fresh: count only topics
    // that another node (the GUI or an external one) is publishing on now.
    isComplete: (s) =>
      controller(s.graph) === undefined &&
      motorSpeeds(s, (n) => n.kind === 'gui' || n.kind === 'external').some((x) => x !== undefined && x !== 0),
  },
  {
    id: 'rewire',
    title: 'つなぎ変える',
    goal: 'センサーの出力トピックを自分で決めた名前に変え、安全制御にもその名前を購読させる。',
    learn: 'ROS 2 のノードはトピック名だけで繋がる。名前を合わせれば、相手のプログラムを変えずに繋ぎ変えられる（疎結合）。',
    hints: [
      '距離センサーの「結線変更」で、出力トピックを /my_distance などに変える。線が切れて、モーターが止まる。',
      '安全制御の入力の「結線変更」で、同じ名前を追加する（パラメータ extra_sensor_topics）。',
    ],
    isComplete: (s) => {
      const listening = new Set(controller(s.graph)?.subscribing ?? []);
      return devices(s.graph, 'sensors').some((n) =>
        n.publishing.some((topic) => topic !== `${n.name}/distance` && listening.has(topic)),
      );
    },
  },
  {
    id: 'switch-led',
    title: 'スイッチで LED を点ける',
    goal: 'スイッチと LED を追加して、スイッチを押すと LED が点くようにつなぐ。',
    learn: '送る側（スイッチ）と受ける側（LED）は、同じトピック名を使ったときだけ繋がる。どちらも相手のことは知らない（Pub/Sub）。',
    hints: [
      'Emulator の上の欄で「スイッチ」と「LED」をそれぞれ追加する（名前は door と desk など）。',
      'スイッチを押しても、まだ LED は点かない。グラフで 2 つのトピックの名前を見比べる。',
      'LED の「結線変更」で、入力トピックをスイッチの出力トピック（/switches/door/pressed など）にする。',
    ],
    isComplete: (s) => ledLitBy(s, (n) => isDevice(n, 'switches')),
  },
  {
    id: 'heat-lamp',
    title: '暑くなったらランプを点ける',
    goal: '温度センサー → 変換ノード → LED とつないで、30 °C 以上になったら LED が点くようにする。',
    learn: '途中のノードがデータを加工して次へ渡す（数値の Float32 → オン/オフの Bool）。小さなノードをつなげて大きな仕組みを作るのが ROS の考え方。',
    hints: [
      '「温度センサー」「変換ノード」「LED」を 1 台ずつ追加する。',
      '変換ノードの入力トピックを温度センサーのトピック（/thermometers/room/temperature など）に、出力トピックを LED の入力トピック（/leds/desk/on など）に変える。',
      '温度センサーのスライダーを 30 °C 以上にする。変換ノードのカードで、入力と出力の値を確かめられる。',
    ],
    isComplete: (s) => {
      const fed = convertersReadingThermometers(s.graph);
      return ledLitBy(s, (n) => fed.has(n.name));
    },
  },
];

export function missionById(id: string): Mission {
  const mission = MISSIONS.find((m) => m.id === id);
  if (!mission) throw new Error(`unknown mission: ${id}`);
  return mission;
}

/** Topics whose messages the missions look at, with the type each one carries. */
export function watchedTopics(graph: RosGraph): { name: string; type: string }[] {
  const topics = new Map<string, string>([[EMERGENCY_STOP_TOPIC, MessageTypes.bool]]);
  for (const n of devices(graph, 'sensors')) for (const t of n.publishing) topics.set(t, MessageTypes.float32);
  for (const n of devices(graph, 'motors')) for (const t of n.subscribing) topics.set(t, MessageTypes.twist);
  for (const n of devices(graph, 'leds')) for (const t of n.subscribing) topics.set(t, MessageTypes.bool);
  return [...topics].map(([name, type]) => ({ name, type })).sort((a, b) => a.name.localeCompare(b.name));
}
