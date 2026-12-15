import { MessageTypes } from '../ros/graph';
import type { RosGraph, RosGraphNode } from '../ros/rosGraph';
import type { TfTree } from '../ros/tf';
import type { ParameterValue, ServiceCall } from '../ros/types';
import type { SensorFacts, Trial, TrialFacts } from '../workbench/trial';
import type { Tested } from '../workbench/useTrials';

/**
 * Learning missions: small goals checked against what is really happening in ROS,
 * the graph (who publishes and subscribes what) and the messages on the devices' topics.
 */

export const EMERGENCY_STOP_TOPIC = '/emergency_stop';
const ADD_DEVICE = '/device_manager/add_device';
const CONTROLLER = '/safety_controller';
/** The safety controller's default threshold (cm). */
const STOP_DISTANCE = 20;
/** Sensors and the controller publish at 10 Hz, so anything older has stopped arriving. */
const FRESH_MS = 1_000;
/** The safety controller's default sensor_timeout (s): it does not use older readings. */
const SENSOR_TIMEOUT = 1.0;
/** A motor's default cmd_timeout (s): it stops by itself after this long without a command. */
const CMD_TIMEOUT = 0.5;

export interface Sample {
  message: unknown;
  receivedAt: number;
}

export interface MissionSnapshot {
  graph: RosGraph;
  /** The latest message received on each watched topic. */
  latest: ReadonlyMap<string, Sample>;
  /** The first message received on each watched topic since the missions started looking. */
  first: ReadonlyMap<string, Sample>;
  /** Every fixed frame that came on /tf_static: each node that has some sends its own, once. */
  staticFrames: TfTree;
  /** The last value read of each watched parameter, by `<node>:<name>`. */
  parameters: ReadonlyMap<string, ParameterValue>;
  /** Calls answered in the service tab since the missions started looking, oldest first. */
  serviceCalls: readonly ServiceCall[];
  /** Trials and sweeps in the driving world that ended since then, oldest first. */
  tests: readonly Tested[];
  now: number;
}

export interface WatchedParameter {
  node: string;
  name: string;
}

export const parameterKey = (p: WatchedParameter) => `${p.node}:${p.name}`;

export interface Mission {
  id: string;
  title: string;
  /** What to achieve, as the learner sees it. */
  goal: string;
  /** The ROS idea the mission is about. */
  learn: string;
  hints: string[];
  /** The id of the sample (src/emulator/samples.ts) the mission starts from, if any. */
  sample?: string;
  isComplete: (snapshot: MissionSnapshot) => boolean;
}

type DeviceNamespace =
  | 'sensors'
  | 'motors'
  | 'switches'
  | 'leds'
  | 'thermometers'
  | 'converters'
  | 'servos'
  | 'buzzers'
  | 'diff_drives'
  | 'color_sensors'
  | 'bldc_motors'
  | 'ultrasonics';

const isDevice = (n: RosGraphNode, namespace: DeviceNamespace) =>
  n.name.startsWith(`/${namespace}/`) && n.kind === 'device';

const devices = (graph: RosGraph, namespace: DeviceNamespace) => graph.nodes.filter((n) => isDevice(n, namespace));

const controller = (graph: RosGraph): RosGraphNode | undefined => graph.nodes.find((n) => n.name === CONTROLLER);

/** Whether the safety controller is in the graph. What was sent to one that is gone, it did not keep. */
export const controllerRunning = (graph: RosGraph): boolean => controller(graph) !== undefined;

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

/**
 * Whether some LED or buzzer is on right now (its input says true) through a topic that one
 * of the `drivers` publishes on.
 */
function switchedOnBy(s: MissionSnapshot, outputs: 'leds' | 'buzzers', drivers: (node: RosGraphNode) => boolean): boolean {
  const driven = new Set(s.graph.nodes.filter(drivers).flatMap((n) => n.publishing));
  return devices(s.graph, outputs).some((output) =>
    output.subscribing.some((topic) => driven.has(topic) && dataOf(freshMessage(s, topic)) === true),
  );
}

/** Whether there is a diff drive and every one is getting a command to stand still right now. */
function everyDiffDriveStopped(s: MissionSnapshot): boolean {
  const bases = devices(s.graph, 'diff_drives');
  return (
    bases.length > 0 &&
    bases.every((n) => n.subscribing.some((topic) => asNumber(linearXOf(freshMessage(s, topic))) === 0))
  );
}

/** Where a color sensor sends the name of the nearest color (std_msgs/String); remapping does not move it. */
const colorNameTopic = (sensor: RosGraphNode) => `${sensor.name}/name`;
/** What a DC motor says it really turns at, after its own watchdog. */
const motorSpeedTopic = (motor: RosGraphNode) => `${motor.name}/speed`;
/** Where a BLDC motor sends what it measures (sensor_msgs/JointState). */
const jointStatesTopic = (motor: RosGraphNode) => `${motor.name}/joint_states`;
/** sensor_msgs/msg/JointState: the first joint's velocity. */
const velocityOf = (message: unknown) => asNumber((message as { velocity?: unknown[] } | undefined)?.velocity?.[0]);
/** A rotor that turns at least this fast (rad/s) counts as spinning. */
const SPINNING = 10;

/** Converters that read a topic one of the `sources` publishes; `accepts` can also look at that topic. */
function convertersReading(
  graph: RosGraph,
  sources: 'thermometers' | 'sensors',
  accepts: (topic: string) => boolean = () => true,
): Set<string> {
  const published = new Set(devices(graph, sources).flatMap((n) => n.publishing));
  return new Set(
    devices(graph, 'converters')
      .filter((n) => n.subscribing.some((topic) => published.has(topic) && accepts(topic)))
      .map((n) => n.name),
  );
}

/** A converter's mode (above or below) as last read, if it has been read. */
const converterMode = (s: MissionSnapshot, converter: string) =>
  s.parameters.get(parameterKey({ node: converter, name: 'mode' }));

/** A servo's action: goals go to `<servo>/move`, their states come on its status topic. */
const actionStatusTopic = (servo: RosGraphNode) => `${servo.name}/move/_action/status`;

/** action_msgs/msg/GoalStatus values of a goal that has ended. */
const GoalStatus = { succeeded: 4, canceled: 5, aborted: 6 } as const;
const ENDED: readonly number[] = Object.values(GoalStatus);

interface GoalStatusMessage {
  goal_info?: { goal_id?: { uuid?: unknown } };
  status?: number;
}

const goalsIn = (message: unknown): GoalStatusMessage[] =>
  (message as { status_list?: GoalStatusMessage[] } | undefined)?.status_list ?? [];
const goalId = (goal: GoalStatusMessage) => JSON.stringify(goal.goal_info?.goal_id?.uuid);

/**
 * Whether a servo's action goal ended with `status` while the missions were looking. Subscribing
 * late brings the goals of the last minutes at once: those that had ended by then do not count.
 */
function goalEndedWhileWatching(s: MissionSnapshot, status: number): boolean {
  return devices(s.graph, 'servos').some((servo) => {
    const topic = actionStatusTopic(servo);
    const endedBefore = new Set(
      goalsIn(s.first.get(topic)?.message)
        .filter((g) => g.status !== undefined && ENDED.includes(g.status))
        .map(goalId),
    );
    return goalsIn(s.latest.get(topic)?.message).some((g) => g.status === status && !endedBefore.has(goalId(g)));
  });
}

/** sensor_msgs/msg/Range as rosbridge sends it: `range` in m, null where ROS has ±inf. */
const rangeOf = (message: unknown) => asNumber((message as { range?: unknown } | undefined)?.range);

/** The safety controller's stop distance as last read, if it has been read. */
function controllerThreshold(s: MissionSnapshot): number | undefined {
  return asNumber(s.parameters.get(parameterKey({ node: CONTROLLER, name: 'threshold' })));
}

/** The safety controller's sensor_timeout (s) as last read, if it has been read. */
function controllerSensorTimeout(s: MissionSnapshot): number | undefined {
  return asNumber(s.parameters.get(parameterKey({ node: CONTROLLER, name: 'sensor_timeout' })));
}

/** kairos_interfaces/srv/AddDevice calls whose answer says the device was added, or that it was not. */
const addDeviceCalls = (s: MissionSnapshot, success: boolean) =>
  s.serviceCalls.filter(
    (call) => call.service === ADD_DEVICE && (call.response as { success?: unknown } | null)?.success === success,
  );

function emergencyStopOn(s: MissionSnapshot): boolean {
  // The controller keeps the last value it got, so an old `true` still holds the brake.
  return dataOf(s.latest.get(EMERGENCY_STOP_TOPIC)?.message) === true;
}

/** So many runs take about a minute, and one that fails every fourth time passes them all 6 times of 100. */
const ENOUGH_RUNS = 10;

const allPassed = (trial: Trial, atLeast: number) =>
  trial.state === 'done' && trial.settings.goal === 'stop' && trial.runs.length >= atLeast && trial.runs.every((run) => run.verdict === 'pass');

/** Whether a trial of enough runs passed them all, with what was set as `accepts` asks. */
const someTrialPassed = (s: MissionSnapshot, accepts: (facts: TrialFacts) => boolean) =>
  s.tests.some((test) => !('steps' in test) && test.facts !== null && allPassed(test, ENOUGH_RUNS) && accepts(test.facts));

/** Loses as much as the mission with the dropouts asks for. */
const losesMuch = (sensor: SensorFacts) => sensor.isSilent && sensor.dropout >= 0.3 && sensor.dropoutDuration >= 1;

export const MISSIONS: readonly Mission[] = [
  {
    id: 'add-sensor',
    title: 'センサーを増やす',
    goal: '2 台目の距離センサーを追加して、安全制御がその値も読むようにする。',
    learn: 'ノードを足すだけで、安全制御が新しいトピックを自動で見つけて購読する（DDS の自動発見）。',
    hints: [
      'Emulator の上の欄で「距離センサー」を選び、名前（例: rear）を入れて「追加」を押す。',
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
    isComplete: (s) => switchedOnBy(s, 'leds', (n) => isDevice(n, 'switches')),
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
      const fed = convertersReading(s.graph, 'thermometers');
      return switchedOnBy(s, 'leds', (n) => fed.has(n.name));
    },
  },
  {
    id: 'servo-follow',
    title: '距離に合わせて腕を動かす',
    goal: 'サーボを追加して、距離センサーの値に合わせて腕が動くようにつなぐ。',
    learn: '同じトピックを何台でも購読できる。センサーの値は安全制御にもサーボにも届き、センサー側は誰が読んでいるかを知らない（1 対多の Pub/Sub）。',
    hints: [
      'Emulator の上の欄で「サーボ」を追加する（名前は arm など）。',
      'サーボの「結線変更」で、入力トピックを距離センサーのトピック（/sensors/front/distance など）にする。',
      '距離センサーのスライダーを動かすと腕が動く。グラフで、センサーのトピックから線が 2 本出ているのを確かめる。',
    ],
    isComplete: (s) => {
      const distances = new Set(devices(s.graph, 'sensors').flatMap((n) => n.publishing));
      return devices(s.graph, 'servos').some((servo) =>
        servo.subscribing.some(
          (topic) => distances.has(topic) && asNumber(dataOf(freshMessage(s, topic))) !== undefined,
        ),
      );
    },
  },
  {
    id: 'doorbell',
    title: '呼び鈴を鳴らす',
    goal: 'スイッチとブザーを追加して、スイッチを押している間だけブザーが鳴るようにつなぐ。',
    learn: '受ける側を取り替えても、送る側はそのまま使える。スイッチは LED にもブザーにも同じ Bool を送っているだけ。',
    hints: [
      'Emulator の上の欄で「スイッチ」と「ブザー」を追加する（名前は door と bell など）。',
      'ブザーの「結線変更」で、入力トピックをスイッチの出力トピック（/switches/door/pressed など）にする。',
      'スイッチを押す。ブザーはカードの表示で鳴っていることを示す（カードの「音を出す」を入れると、実際に音が出る）。',
    ],
    isComplete: (s) => switchedOnBy(s, 'buzzers', (n) => isDevice(n, 'switches')),
  },
  {
    id: 'parking-alarm',
    title: '近づいたら警告を鳴らす',
    goal: `距離センサー → 変換ノード → ブザーとつないで、障害物が ${STOP_DISTANCE} cm 以下に近づいたらブザーが鳴るようにする。`,
    learn: '同じ変換ノードでも、条件（以上・以下）としきい値のパラメータを変えれば別の働きをする。プログラムを書き換えずに振る舞いを変えられる。',
    hints: [
      '「変換ノード」と「ブザー」を追加する。',
      `変換ノードの条件を「以下で true」、しきい値を ${STOP_DISTANCE} にする。`,
      '変換ノードの入力トピックを距離センサーのトピック（/sensors/front/distance など）に、出力トピックをブザーの入力トピック（/buzzers/beep/on など）に変える。',
      `距離センサーのスライダーを ${STOP_DISTANCE} cm 以下にする。`,
    ],
    isComplete: (s) => {
      // The sensor must read close: a converter left at "at or above" sounds the buzzer while it is far.
      const close = (topic: string) => {
        const reading = asNumber(dataOf(freshMessage(s, topic)));
        return reading !== undefined && reading <= STOP_DISTANCE;
      };
      const near = convertersReading(s.graph, 'sensors', close);
      return switchedOnBy(s, 'buzzers', (n) => near.has(n.name));
    },
  },
  {
    id: 'own-driver',
    title: '自分のノードでモーターを動かす',
    goal: '「ノード作成」タブで、距離センサーの値を読んでモーターへ指令を送るノードを書き、モーターを回す。',
    learn: '自分で書いたノードも、デバイスと同じくトピック名だけで繋がる。安全制御がしていることも「受けて、加工して、送る」ノード 1 つにすぎない。',
    hints: [
      'ワークベンチの「ノード作成」タブで、ひな形「受けて加工して送る」を追加する。距離センサーを読むところは、そのまま使える。',
      '送る型を Twist（from geometry_msgs.msg import Twist）、送り先を /motors/main/cmd_vel に変える。速さは linear.x に入れる（例: msg = Twist(); msg.linear.x = 0.3）。',
      '安全制御も同じトピックへ送っていると、どちらの指令かわからない。安全制御カードの「停止（Kill）」で止めるか、モーターの「結線変更」で自分のノードのトピックを読ませる。',
      '近いときは 0、遠いときは 0.3 を送るようにすれば、安全制御と同じ働きになる。グラフで、自分のノードがセンサーとモーターの間に入ったのを確かめる。',
    ],
    isComplete: (s) => {
      const sensorTopics = new Set(devices(s.graph, 'sensors').flatMap((n) => n.publishing));
      // A topic the controller (or the GUI) also sends to mixes their commands with the node's own.
      const sentByOthers = new Set(s.graph.nodes.filter((n) => n.kind !== 'external').flatMap((n) => n.publishing));
      const ownCommands = new Set(
        s.graph.nodes
          .filter((n) => n.kind === 'external' && n.subscribing.some((topic) => sensorTopics.has(topic)))
          .flatMap((n) => n.publishing)
          .filter((topic) => !sentByOthers.has(topic)),
      );
      return devices(s.graph, 'motors').some((motor) =>
        motor.subscribing.some((topic) => {
          const speed = ownCommands.has(topic) ? asNumber(linearXOf(freshMessage(s, topic))) : undefined;
          return speed !== undefined && speed !== 0;
        }),
      );
    },
  },
  {
    id: 'farther-stop',
    title: '止まる距離を変える',
    goal: `安全制御のパラメータ threshold（止まる距離）を ${STOP_DISTANCE} cm より大きくして、${STOP_DISTANCE} cm より遠い障害物の前でモーターを止める。`,
    learn: 'パラメータを変えると、動いているノードの振る舞いが、プログラムを書き換えず、ノードを再起動することもなく変わる。',
    hints: [
      `いまの値は、ワークベンチの「コンソール」タブで ros2 param get /safety_controller threshold を実行すると見られる（既定は ${STOP_DISTANCE}.0）。`,
      'ros2 param set /safety_controller threshold 40.0 で 40 cm にする。小数点を付ける（40 と書くと整数とみなされ、型が違うと断られる）。安全制御カードの「しきい値」のスライダーでも変えられる。',
      `距離センサーのスライダーを、${STOP_DISTANCE} cm より遠く、新しい threshold 以下（たとえば 30 cm）にする。`,
    ],
    // The threshold itself is read: cruise_speed at 0 also leaves the motors at 0 on a clear road.
    isComplete: (s) => {
      const threshold = controllerThreshold(s);
      const readings = sensorReadings(s);
      return (
        controller(s.graph) !== undefined &&
        threshold !== undefined &&
        threshold > STOP_DISTANCE &&
        !emergencyStopOn(s) &&
        readings.length > 0 &&
        readings.every((d) => d > STOP_DISTANCE) &&
        readings.some((d) => d <= threshold) &&
        everyMotorStopped(s)
      );
    },
  },
  {
    id: 'service-add',
    title: 'サービスでセンサーを足す',
    goal: '「サービス呼び出し」タブで /device_manager/add_device を呼び出して、距離センサーを 1 台足す。',
    learn: 'サービスは、相手を決めて頼み（リクエスト）、返事（レスポンス）を 1 つ受け取る仕組み。トピックは送りっぱなしで、届いたかどうかも分からない。Emulator の「追加」ボタンも、中で同じサービスを呼んでいる。',
    hints: [
      'ワークベンチの「サービス呼び出し」タブで /device_manager/add_device を選ぶ。リクエストの例 { "kind": "sensor", "name": "rear" } が入る。',
      'rear という距離センサーがもういるときは、name を left など別の名前に変える。',
      '「呼び出す」を押す。レスポンスに "success": true が返り、Emulator とグラフに新しいセンサーが現れる。',
    ],
    isComplete: (s) => {
      const sensors = new Set(devices(s.graph, 'sensors').map((n) => n.name));
      return addDeviceCalls(s, true).some(
        ({ request }) => request.kind === 'sensor' && sensors.has(`/sensors/${String(request.name)}`),
      );
    },
  },
  {
    id: 'service-refused',
    title: '断られた返事を読む',
    goal: '「サービス呼び出し」タブで、もう使っている名前のデバイスを足そうとして、断られた理由をレスポンスから読む。',
    learn: '呼び出しが届いて返事が来たことと、頼みが通ったことは別。返事の中身（success と message）を見て、はじめて結果が分かる。頼む側のプログラムは、断られたときの動きも決めておく。',
    hints: [
      '/device_manager/add_device のリクエストの name を、いま動いているデバイスの名前にする（例: { "kind": "sensor", "name": "front" }）。',
      '「呼び出す」を押すと、レスポンスに "success": false と、断られた理由（message）が入る。',
      '呼び出しログには「成功」と出る。返事が届いたという意味で、頼みが通ったという意味ではない。',
    ],
    isComplete: (s) => addDeviceCalls(s, false).length > 0,
  },
  {
    id: 'action-goal',
    title: 'アクションでサーボを動かす',
    goal: '「アクション」タブで、サーボにゴール（目標の角度）を送り、腕がそこへ着くまで見届ける。',
    learn: 'アクションは、時間のかかる仕事を頼む仕組み。トピックと違い、途中経過（フィードバック）が届き、終わると結果（成功・失敗）が返る。',
    hints: [
      'Emulator の上の欄で「サーボ」を追加する（名前は arm など）。',
      'ワークベンチの「アクション」タブで /servos/arm/move を選ぶ。ゴールに { "angle": 150, "speed": 30 } と書いて「ゴールを送る」を押す。',
      '腕が動いている間、フィードバックに今の角度と残りの角度が届く。着いたら状態が「成功 (SUCCEEDED)」になり、結果に止まった角度が入る。',
    ],
    isComplete: (s) => goalEndedWhileWatching(s, GoalStatus.succeeded),
  },
  {
    id: 'action-cancel',
    title: 'アクションを途中で取り消す',
    goal: 'サーボにゆっくり動くゴールを送り、着く前に取り消して、腕をその場で止める。',
    learn: 'アクションは途中で取り消せる。頼んだ側が取り消しを送ると、頼まれた側は仕事を止めて「取り消し」で終える（トピックの指令にはない仕組み）。',
    hints: [
      '「アクション」タブで、遠くまでゆっくり動くゴール（例: { "angle": 180, "speed": 10 }）を送る。',
      '腕が動いている間に「キャンセル」を押す。状態が「キャンセル (CANCELED)」になり、腕はその場で止まる。',
      'すぐ着いてしまうと取り消せない。speed を小さくするか、遠い角度にする。',
    ],
    isComplete: (s) => goalEndedWhileWatching(s, GoalStatus.canceled),
  },
  {
    id: 'static-frame',
    title: '座標系を足す',
    goal: 'コンソールで static_transform_publisher を動かして、サーボの腕の先（<名前>_tip）に新しい座標系（たとえば手先の gripper）を足す。',
    learn: '座標系は、どのノードからでも木に足せる。動かない座標系は /tf_static に一度だけ流せばよい。親の腕が回ると、足した座標系も一緒に動く（親からたどって位置を求めるから）。',
    hints: [
      'Emulator の上の欄で「サーボ」を追加する（名前は arm など）。ワークベンチの「座標系 (tf)」タブで、base → arm_arm → arm_tip の木を確かめる。',
      'コンソールで ros2 run tf2_ros static_transform_publisher --x 0.05 --frame-id arm_tip --child-frame-id gripper を実行する（「停止」を押すまで動き続ける）。',
      '座標系タブの木で、arm_tip の下に gripper（固定）が増える。「どこを」で gripper を選んでサーボを動かすと、gripper も一緒に回る。',
    ],
    isComplete: (s) => {
      const servoFrames = new Set(
        devices(s.graph, 'servos').flatMap((n) => {
          const name = n.name.slice(n.name.lastIndexOf('/') + 1);
          return [`${name}_arm`, `${name}_tip`];
        }),
      );
      return [...s.staticFrames.values()].some((frame) => servoFrames.has(frame.parent));
    },
  },
  {
    id: 'car-early-brake',
    title: '自動運転車のブレーキを早める',
    sample: 'car',
    goal: `サンプル「自動運転車」で、障害物が ${STOP_DISTANCE} cm より遠いうちに、車体が止まってブレーキランプも点くようにする。`,
    learn: '「止まる距離」は、止める安全制御と、ランプを点ける変換ノードがそれぞれのパラメータで持っている。ノードは互いの設定を知らないので、仕組み全体で値をそろえるのは作る人の仕事。',
    hints: [
      'この欄の「サンプル「自動運転車」を開く」か、メニューの「ファイル」→「サンプルを開く」→「自動運転車」で開く。',
      `安全制御カードの「しきい値」を 30 にする（止まる距離）。距離センサー front を 25 cm にすると車体は止まるが、ブレーキランプはまだ点かない。`,
      '変換ノード brake のしきい値も 30 にする（条件は「以下で true」のまま）。両方そろうと、25 cm で止まってランプも点く。',
    ],
    isComplete: (s) => {
      const threshold = controllerThreshold(s);
      const readings = sensorReadings(s);
      const near = (topic: string) => {
        const reading = asNumber(dataOf(freshMessage(s, topic)));
        return reading !== undefined && reading > STOP_DISTANCE;
      };
      const brakes = new Set(
        [...convertersReading(s.graph, 'sensors', near)].filter((name) => converterMode(s, name) === 'below'),
      );
      return (
        controller(s.graph) !== undefined &&
        threshold !== undefined &&
        !emergencyStopOn(s) &&
        readings.length > 0 &&
        readings.every((d) => d > STOP_DISTANCE) &&
        readings.some((d) => d <= threshold) &&
        everyDiffDriveStopped(s) &&
        switchedOnBy(s, 'leds', (n) => brakes.has(n.name))
      );
    },
  },
  {
    id: 'amr-red-mark',
    title: '赤い印で止まる',
    sample: 'amr',
    goal: 'サンプル「搬送ロボット」で、床の色センサーが赤を見たら安全制御に車体を止めさせる。色を読んで安全制御へ送るノードは、自分で書く。',
    learn: '安全制御は「Float32 の距離」を受けるだけで、送り手が距離センサーかどうかを気にしない。色の名前（標準の型 String）を距離に変えるノードを挟めば、プログラムを変えずに止める理由を増やせる。',
    hints: [
      'この欄の「サンプル「搬送ロボット」を開く」か、メニューの「ファイル」→「サンプルを開く」→「搬送ロボット」で開く。カラーセンサー floor は、見ている色の名前を /color_sensors/floor/name（std_msgs/String）に送っている。',
      '「ノード作成」で、ひな形「受けて加工して送る」を追加する。受けるのを String（from std_msgs.msg import String）の /color_sensors/floor/name に、送るのを Float32 の /floor_mark/distance に変える。',
      "受けた msg.data が 'red' なら Float32(data=0.0)、そうでなければ Float32(data=100.0) を送る。実行したら、グラフにノードが現れるのを確かめる。",
      '安全制御の入力の「結線変更」で /floor_mark/distance を追加する（パラメータ extra_sensor_topics）。カラーセンサー floor の色を赤にすると止まる。',
      '/emergency_stop は非常停止スイッチ estop がいつも false を送っているので、そこへ true を送っても打ち消される。',
    ],
    isComplete: (s) => {
      const red = new Set(
        devices(s.graph, 'color_sensors')
          .map(colorNameTopic)
          .filter((topic) => dataOf(freshMessage(s, topic)) === 'red'),
      );
      const listening = new Set(controller(s.graph)?.subscribing ?? []);
      const ownInput = s.graph.nodes.some(
        (n) =>
          n.kind === 'external' &&
          n.subscribing.some((topic) => red.has(topic)) &&
          n.publishing.some((topic) => listening.has(topic)),
      );
      return ownInput && everyDiffDriveStopped(s);
    },
  },
  {
    id: 'drone-throttle',
    title: '4 つのプロペラを 1 つの指令で回す',
    sample: 'drone',
    goal: 'サンプル「ドローン」で、4 つのブラシレスモーターが同じ 1 つのトピックの指令を受けるようにつなぎ変え、そのトピックに 1 回送ってプロペラを全部回す。',
    learn: '受ける側の入力トピックを同じ名前にそろえれば、1 つのメッセージが全員に届く。また、指令（command）を送っても、測った速さ（joint_states）はすぐには追いつかない。',
    hints: [
      'この欄の「サンプル「ドローン」を開く」か、メニューの「ファイル」→「サンプルを開く」→「ドローン」で開く。',
      '4 つの BLDC モーターの「結線変更」で、入力トピックをすべて同じ名前（例: /drone/throttle）にする。',
      '「トピック送信」でトピックに /drone/throttle を選び、{ "data": 50 } を「単発送信」する（型は std_msgs/msg/Float64）。',
      'カードで、指令は 50 rad/s なのに、実際の速さが少しずつ追いつくのを確かめる。',
    ],
    isComplete: (s) => {
      const rotors = devices(s.graph, 'bldc_motors');
      if (rotors.length < 2) return false;
      const shared = rotors[0].subscribing.filter((topic) => rotors.every((r) => r.subscribing.includes(topic)));
      return (
        shared.length > 0 &&
        rotors.every((r) => Math.abs(velocityOf(freshMessage(s, jointStatesTopic(r))) ?? 0) >= SPINNING)
      );
    },
  },
  {
    id: 'sonar-stop',
    title: '超音波距離センサーで止める',
    goal: `超音波距離センサーの出力トピックを自分で決めた名前に変えて安全制御につなぎ直し、その超音波距離センサーが近くの障害物を見つけたら、モーターを止めさせる（しきい値の ${STOP_DISTANCE} cm は ${STOP_DISTANCE / 100} m）。`,
    learn: '超音波距離センサーは標準の型 sensor_msgs/Range でメートルを送り、距離センサーは Float32 でセンチメートルを送る。安全制御は送り手の型を見て読み方を変え、cm にそろえて比べる。トピック名だけでなく型も、送り手と受け手の約束になっている。',
    hints: [
      'Emulator の上の欄で「超音波距離センサー」を選び、名前（例: sonar）を入れて「追加」を押す。安全制御がないときは「安全制御を起動」、モーターがないときは「DC モーター」も追加する。',
      '超音波距離センサーの「結線変更」で、出力トピックを /my_sonar などに変える。',
      '安全制御の入力の「結線変更」で、同じ名前を追加する（パラメータ extra_sensor_topics）。安全制御は、送り手が Range なのを見て、メートルとして読む。',
      `超音波距離センサーのスライダーを ${STOP_DISTANCE} cm 以下（例: 15 cm）にする。受信値（range）は 0.150 m と、メートルで届く。距離センサーは ${STOP_DISTANCE} cm より遠いままにする。`,
    ],
    isComplete: (s) => {
      const listening = new Set(controller(s.graph)?.subscribing ?? []);
      const threshold = controllerThreshold(s) ?? STOP_DISTANCE;
      const sonarSeesIt = devices(s.graph, 'ultrasonics').some((n) =>
        n.publishing.some((topic) => {
          const range = rangeOf(freshMessage(s, topic));
          return (
            topic !== `${n.name}/range` && listening.has(topic) && range !== undefined && range * 100 <= threshold
          );
        }),
      );
      return (
        sonarSeesIt && !emergencyStopOn(s) && sensorReadings(s).every((d) => d > threshold) && everyMotorStopped(s)
      );
    },
  },
  {
    id: 'quiet-sensor',
    title: '途切れたセンサーを使わない',
    goal: '「トピック送信」で自分のトピックに距離を送り続けて安全制御につなぎ、送るのを止める。値が途切れると、有効時間（sensor_timeout）のあとで安全制御がモーターを止めるのを確かめる。',
    learn: '安全制御は、有効時間より古いセンサー値を使わない。送り手が黙ったとき、最後の値のまま走り続けるのではなく、道が空いているか分からないとみなして止める（フェイルセーフ）。',
    hints: [
      '距離センサー front を削除する。センサーが残っていると、その値で走り続ける。',
      '「トピック送信」で、トピック名を /my_distance、型を std_msgs/msg/Float32 にし、{ "data": 80 } を「連続送信」する。',
      '安全制御の入力の「結線変更」で /my_distance を追加する（パラメータ extra_sensor_topics）。モーターが前進する。',
      '「停止」で連続送信を止める。安全制御カードで /my_distance が「古い（使っていない）」になり、モーターが止まる。有効時間のスライダーを 2 秒にすると、止まるまでが長くなる。',
    ],
    isComplete: (s) => {
      const node = controller(s.graph);
      if (!node) return false;
      const threshold = controllerThreshold(s) ?? STOP_DISTANCE;
      const timeout = controllerSensorTimeout(s) ?? SENSOR_TIMEOUT;
      const fromGui = new Set(s.graph.nodes.filter((n) => n.kind === 'gui').flatMap((n) => n.publishing));
      // The last distance the GUI sent was clear, and is now older than the controller uses.
      const wentQuiet = node.subscribing.some((topic) => {
        const sample = fromGui.has(topic) ? s.latest.get(topic) : undefined;
        const clear = (asNumber(dataOf(sample?.message)) ?? 0) > threshold;
        return sample !== undefined && clear && s.now - sample.receivedAt > timeout * 1000;
      });
      return (
        wentQuiet && !emergencyStopOn(s) && sensorReadings(s).every((d) => d > threshold) && everyMotorStopped(s)
      );
    },
  },
  {
    id: 'motor-timeout',
    title: 'モーターが自分で止まる',
    goal: 'モーターの「止まるまで」（cmd_timeout）を 0.5 秒より長くしてから、指令の送り手をなくす。送り手がいなくなっても、モーターはその時間だけ最後の指令で回り、そのあと自分で止まるのを確かめる。',
    learn: 'モーターのノードも、指令が cmd_timeout のあいだ届かなければ自分で止まる（ウォッチドッグ）。送り手が落ちても走り続けないように、受け手の側でも安全側に倒す。',
    hints: [
      'モーターカードの「止まるまで」のスライダーを 2 秒にする（パラメータ cmd_timeout）。',
      '安全制御カードの「停止（Kill）」を押す。指令の送り手がいなくなる。',
      'モーターの「実際の速度」は 0.50 のまま 2 秒続き、そのあと 0.00 になる。',
      '「トピック送信」で /motors/main/cmd_vel に連続送信してから「停止」しても、同じように止まる。',
    ],
    isComplete: (s) =>
      devices(s.graph, 'motors').some((motor) => {
        const timeout = asNumber(s.parameters.get(parameterKey({ node: motor.name, name: 'cmd_timeout' })));
        // Only a time the learner set: with the default, stopping the controller (mission 4) would do.
        if (timeout === undefined || timeout <= CMD_TIMEOUT) return false;
        const turning = asNumber(dataOf(freshMessage(s, motorSpeedTopic(motor))));
        const wentQuiet = motor.subscribing.some((topic) => {
          const last = s.latest.get(topic);
          const go = asNumber(linearXOf(last?.message)) ?? 0;
          return last !== undefined && go !== 0 && s.now - last.receivedAt > timeout * 1000;
        });
        return wentQuiet && turning === 0;
      }),
  },
  {
    id: 'run-passes',
    title: 'ぶつからない停止距離を見つける',
    sample: 'drive',
    goal: `サンプル「走行テスト」で、センサーの遅れ（0.2 秒）と加速の限界（0.5 m/s²）はそのままに、柱にぶつからない停止距離を決める。繰り返し試験を ${ENOUGH_RUNS} 回以上行い、すべて合格させる。`,
    learn: '測った値は遅れて届き、車体は急には止まれない。止まるまでに進む距離は、速さ ×（遅れ + 周期 2 回分）+ 速さ² ÷（2 × 加速の限界）で見積もれる。この車体では約 45 cm。1 回止まれただけでは、ぎりぎりの値かどうかは分からない。',
    hints: [
      'この欄の「サンプル「走行テスト」を開く」で開き、下の「走行環境」タブを見る。停止距離が 20 cm のままでは、柱にぶつかる。',
      '安全制御カードの「しきい値」が停止距離。上げてから「最初の位置に戻す」を押すと、もう一度走る。',
      `「走行環境」タブの下の「繰り返し試験」で、回数を ${ENOUGH_RUNS} にして「試験を始める」を押す。1 分ほどかかる。1 回でもぶつかったら、停止距離を上げてやり直す。`,
    ],
    isComplete: (s) =>
      someTrialPassed(
        s,
        ({ maxAcceleration, sensors }) =>
          maxAcceleration > 0 && maxAcceleration <= 0.5 && sensors.some((sensor) => sensor.delay >= 0.2),
      ),
  },
  {
    id: 'sweep-edge',
    title: '合格の割合が変わる境目を見る',
    sample: 'drive',
    goal: '繰り返し試験の「変えるもの」で停止距離を選び、1 通り 3 回以上で試す。ぶつかる値と、すべて合格する値の両方が入るように範囲を決める。',
    learn: '合格の割合は、ある値で急に変わるとは限らない。また、3 回とも合格しても、95% の確かさで言えるのは「合格は 44% 以上」まで。境目に近い値ほど、回数を増やして確かめる。',
    hints: [
      'サンプル「走行テスト」を開き、「走行環境」タブの下の「繰り返し試験」で、「変えるもの」を「停止距離」にする。',
      '「から」を 20、「まで」を 60、「きざみ」を 20、「回数」を 3 にすると、9 回で 1 分ほど。',
      '図の点が合格の割合、縦の線が 95% の確かさで言える範囲。回数を増やすと、線が短くなる。',
    ],
    isComplete: (s) =>
      s.tests.some(
        (test) =>
          'steps' in test &&
          test.state === 'done' &&
          test.parameter === 'threshold' &&
          test.steps.every(({ trial }) => trial.runs.length >= 3) &&
          test.steps.some(({ trial }) => trial.runs.some((run) => run.verdict === 'hit')) &&
          test.steps.some(({ trial }) => allPassed(trial, 3)),
      ),
  },
  {
    id: 'dropout-stop',
    title: '途切れるセンサーでも止まる',
    sample: 'drive',
    goal: `超音波距離センサーの欠測を 30% 以上、途切れる長さを 1 秒以上（失われた値は「届かない」）にする。停止距離は 60 cm 以下のまま有効時間を決め直し、繰り返し試験の ${ENOUGH_RUNS} 回以上をすべて合格させる。`,
    learn: '安全制御は、途切れてからも有効時間のあいだは最後の値で走り続ける。有効時間を短くすると、途切れたことに早く気づいて止まれる。短くしすぎると、ふつうの遅れやゆらぎでも止まる。',
    hints: [
      'サンプル「走行テスト」を開き、安全制御の「しきい値」を 60 cm にする。',
      '超音波距離センサー front のカードで「欠測」を 30%、「途切れる長さ」を 1.0 秒にする。有効時間が 1.0 秒のままだと、6 回に 1 回ほどぶつかる。',
      '安全制御カードの「有効時間」を短くして（例: 0.3 秒）、繰り返し試験をする。途切れるたびに止まるので、1 回が長くなる。「止まらない」で不合格になったら、制限時間を延ばす。',
    ],
    isComplete: (s) =>
      someTrialPassed(s, ({ threshold, sensors }) => {
        // The controller does not read a LiDAR, and one that loses nothing would make up for the others.
        const read = sensors.filter((sensor) => sensor.kind === 'ultrasonic');
        return threshold !== null && threshold <= 60 && read.length > 0 && read.every(losesMuch);
      }),
  },
  {
    id: 'one-sensor-silent',
    title: '1 つでも途切れたら止める',
    sample: 'drive',
    goal: '車体の後ろにも超音波距離センサーを載せてから、前のセンサーの値をすべて「届かない」にする。後ろのセンサーが遠くを測っていても、安全制御に車体を止めさせる。',
    learn: '安全制御は、ふだんは途切れたセンサーを無視し、残りのセンサーだけで決める。後ろが空いていれば、前が見えなくても走り続ける。どのセンサーも代わりがないなら、1 つでも途切れたら止める（stop_on_silence）。どちらが安全かは、センサーの役割で決まる。',
    hints: [
      'サンプル「走行テスト」を開き、「超音波距離センサー」を rear という名前で追加する。カードの「載せる先」を rover、「取り付ける向き」を 180° にする。',
      'front のカードの「欠測」を 100% にして「最初の位置に戻す」を押す。後ろが空いているので走り続け、柱にぶつかる。',
      '安全制御カードの「1 つでも途切れたら止める」を入れる。front が「途切れている（止める）」になり、車体が止まる。',
    ],
    isComplete: (s) => {
      const node = controller(s.graph);
      if (!node || s.parameters.get(parameterKey({ node: CONTROLLER, name: 'stop_on_silence' })) !== true) return false;
      const listening = new Set(node.subscribing);
      const threshold = controllerThreshold(s) ?? STOP_DISTANCE;
      const timeout = controllerSensorTimeout(s) ?? SENSOR_TIMEOUT;
      let someSilent = false;
      let someHeard = false;
      for (const sonar of devices(s.graph, 'ultrasonics')) {
        const losesAll = (asNumber(s.parameters.get(parameterKey({ node: sonar.name, name: 'dropout' }))) ?? 0) >= 1;
        for (const topic of sonar.publishing.filter((t) => listening.has(t))) {
          const sample = s.latest.get(topic);
          // One just added has sent nothing yet either, and stops the base for a moment.
          if (sample ? s.now - sample.receivedAt > timeout * 1000 : losesAll) someSilent = true;
          else if (sample) {
            // null is out of range: nothing near, or the sensor would have stopped the base before.
            if ((rangeOf(sample.message) ?? Infinity) * 100 <= threshold) return false;
            someHeard = true;
          }
        }
      }
      return (
        someSilent &&
        someHeard &&
        !emergencyStopOn(s) &&
        sensorReadings(s).every((d) => d > threshold) &&
        everyDiffDriveStopped(s)
      );
    },
  },
];

/** The chapters the mission picker lists the missions under: those of the slide deck's mission list, and the driving world. */
export const MISSION_GROUPS: readonly { title: string; missions: readonly string[] }[] = [
  { title: 'トピックの基本', missions: ['add-sensor', 'obstacle-stop', 'emergency-stop', 'drive-without-controller', 'rewire'] },
  { title: 'デバイスを組み合わせる', missions: ['switch-led', 'heat-lamp', 'servo-follow', 'doorbell', 'parking-alarm'] },
  {
    title: 'ワークベンチを使う',
    missions: [
      'own-driver',
      'farther-stop',
      'service-add',
      'service-refused',
      'action-goal',
      'action-cancel',
      'static-frame',
    ],
  },
  {
    title: 'サンプルと応用',
    missions: ['car-early-brake', 'amr-red-mark', 'drone-throttle', 'sonar-stop', 'quiet-sensor', 'motor-timeout'],
  },
  { title: '走行環境で試す', missions: ['run-passes', 'sweep-edge', 'dropout-stop', 'one-sensor-silent'] },
];

export function missionById(id: string): Mission {
  const mission = MISSIONS.find((m) => m.id === id);
  if (!mission) throw new Error(`unknown mission: ${id}`);
  return mission;
}

/** Parameters the missions look at: only those of nodes that are running. */
export function watchedParameters(graph: RosGraph): WatchedParameter[] {
  const watched: WatchedParameter[] = controller(graph)
    ? [
        { node: CONTROLLER, name: 'threshold' },
        { node: CONTROLLER, name: 'sensor_timeout' },
        { node: CONTROLLER, name: 'stop_on_silence' },
      ]
    : [];
  for (const n of devices(graph, 'motors')) watched.push({ node: n.name, name: 'cmd_timeout' });
  for (const n of devices(graph, 'converters')) watched.push({ node: n.name, name: 'mode' });
  for (const n of devices(graph, 'ultrasonics')) watched.push({ node: n.name, name: 'dropout' });
  return watched;
}

/** Topics whose messages the missions look at, with the type each one carries. */
export function watchedTopics(graph: RosGraph): { name: string; type: string }[] {
  const topics = new Map<string, string>([[EMERGENCY_STOP_TOPIC, MessageTypes.bool]]);
  for (const n of devices(graph, 'sensors')) for (const t of n.publishing) topics.set(t, MessageTypes.float32);
  for (const n of devices(graph, 'motors')) {
    for (const t of n.subscribing) topics.set(t, MessageTypes.twist);
    topics.set(motorSpeedTopic(n), MessageTypes.float32);
  }
  for (const n of devices(graph, 'servos')) topics.set(actionStatusTopic(n), MessageTypes.goalStatusArray);
  for (const n of devices(graph, 'diff_drives')) for (const t of n.subscribing) topics.set(t, MessageTypes.twist);
  for (const n of devices(graph, 'color_sensors')) topics.set(colorNameTopic(n), MessageTypes.string);
  for (const n of devices(graph, 'bldc_motors')) topics.set(jointStatesTopic(n), MessageTypes.jointState);
  for (const n of devices(graph, 'ultrasonics')) for (const t of n.publishing) topics.set(t, MessageTypes.range);
  // Distances someone else (the GUI, a node of one's own) sends to the controller.
  const float32Topics = new Set(graph.topics.filter((t) => t.type === MessageTypes.float32).map((t) => t.name));
  for (const t of controller(graph)?.subscribing ?? []) {
    if (float32Topics.has(t) && !topics.has(t)) topics.set(t, MessageTypes.float32);
  }
  // An LED or buzzer wired to a sensor or motor topic by mistake must not change how that topic is read.
  for (const outputs of ['leds', 'buzzers'] as const) {
    for (const n of devices(graph, outputs)) {
      for (const t of n.subscribing) if (!topics.has(t)) topics.set(t, MessageTypes.bool);
    }
  }
  return [...topics].map(([name, type]) => ({ name, type })).sort((a, b) => a.name.localeCompare(b.name));
}
