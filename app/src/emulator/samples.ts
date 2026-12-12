import type { Setup, SetupDevice } from './setupFile';

/** A setup that comes with the app, for a kind of robot, opened from ファイル > サンプルを開く. */
export interface Sample {
  id: string;
  /** What the menu calls it. */
  title: string;
  /** What the robot is made of and what to try, shown once it is loaded. */
  description: string;
  setup: Setup;
}

// Only type imports above: the main process reads the ids and titles for its menu too.
const setup = (devices: SetupDevice[]): Setup => ({ format: 'kairos-setup', version: 1, devices });

/** A base with a delayed sensor and a limited acceleration, in the room with a pillar ahead. */
const ROVER_IN_ROOM: SetupDevice[] = [
  { kind: 'ultrasonic', name: 'front', parameters: { mount: 'rover', delay: 0.2 } },
  { kind: 'lidar', name: 'top', parameters: { mount: 'rover' } },
  { kind: 'diff_drive', name: 'rover', parameters: { max_acceleration: 0.5 } },
  { kind: 'world', name: 'world', parameters: { pillars: ['1.5, 0.0, 0.25'] } },
];

export const SAMPLES: readonly Sample[] = [
  {
    id: 'arm',
    title: 'アームロボット',
    description:
      '台座をステッピングモーター、肩と肘をサーボ、つかむ手を直動アクチュエータで動かします。肘のサーボは手先の距離センサーにつないであるので、距離を変えると肘が曲がります。色センサーで、つかむ物の色を見分けます。',
    setup: setup([
      { kind: 'sensor', name: 'hand', parameters: { distance: 60 } },
      { kind: 'color_sensor', name: 'work', parameters: { color: 'red' } },
      { kind: 'stepper', name: 'base', parameters: {} },
      { kind: 'servo', name: 'shoulder', parameters: {} },
      { kind: 'servo', name: 'elbow', parameters: { topic: '/sensors/hand/distance' } },
      { kind: 'linear_actuator', name: 'gripper', parameters: {} },
    ]),
  },
  {
    id: 'car',
    title: '自動運転車',
    description:
      '二輪の車体を安全制御が走らせ、前の距離センサーが 20 cm 以下になると止めます。そのとき変換ノードがブレーキランプを点けます。LiDAR・GPS・IMU も載せてあるので、トピック一覧や座標系のタブで中身を見てみましょう。',
    setup: setup([
      { kind: 'sensor', name: 'front', parameters: { distance: 50 } },
      { kind: 'converter', name: 'brake', parameters: { topic: '/sensors/front/distance', output_topic: '/leds/brake/on', threshold: 20, mode: 'below' } },
      { kind: 'led', name: 'brake', parameters: { color: 'red' } },
      { kind: 'lidar', name: 'roof', parameters: { obstacle_angle: 30, obstacle_distance: 1.2 } },
      { kind: 'gps', name: 'gnss', parameters: { fix: 'gbas' } },
      { kind: 'imu', name: 'body', parameters: {} },
      { kind: 'diff_drive', name: 'base', parameters: {} },
      { kind: 'controller', name: 'safety_controller', parameters: {} },
    ]),
  },
  {
    id: 'biped',
    title: '二足歩行ロボット',
    description:
      '左右の股と膝の 4 つのサーボで脚を動かし、胴体の IMU で傾きを測ります。足裏のスイッチを押すと、その足の LED が点いて接地を知らせます。IMU の pitch を変えて、前に傾いたときの値を見てみましょう。',
    setup: setup([
      { kind: 'imu', name: 'torso', parameters: { pitch: 5 } },
      { kind: 'switch', name: 'foot_l', parameters: {} },
      { kind: 'switch', name: 'foot_r', parameters: {} },
      { kind: 'servo', name: 'hip_l', parameters: {} },
      { kind: 'servo', name: 'knee_l', parameters: {} },
      { kind: 'servo', name: 'hip_r', parameters: {} },
      { kind: 'servo', name: 'knee_r', parameters: {} },
      { kind: 'led', name: 'foot_l', parameters: { topic: '/switches/foot_l/pressed', color: 'green' } },
      { kind: 'led', name: 'foot_r', parameters: { topic: '/switches/foot_r/pressed', color: 'green' } },
    ]),
  },
  {
    id: 'amr',
    title: '搬送ロボット',
    description:
      '倉庫で荷物を運ぶ二輪の車体です。安全制御が前の距離センサーを見て走らせ、直動アクチュエータで荷台を持ち上げます。床の色センサーで置き場の印を読みます。非常停止スイッチを押すと、車体が止まってブザーが鳴ります。',
    setup: setup([
      { kind: 'sensor', name: 'front', parameters: { distance: 80 } },
      { kind: 'lidar', name: 'nav', parameters: {} },
      { kind: 'color_sensor', name: 'floor', parameters: { color: 'blue' } },
      { kind: 'switch', name: 'estop', parameters: { topic: '/emergency_stop' } },
      { kind: 'buzzer', name: 'alarm', parameters: { topic: '/emergency_stop' } },
      { kind: 'linear_actuator', name: 'lift', parameters: {} },
      { kind: 'diff_drive', name: 'base', parameters: {} },
      { kind: 'controller', name: 'safety_controller', parameters: {} },
    ]),
  },
  {
    id: 'drone',
    title: 'ドローン',
    description:
      '4 つのブラシレスモーターでプロペラを回し、IMU で姿勢、GPS で位置、下向きの超音波センサーで地面までの高さを測ります。バッテリーの温度が 45 °C 以上になると、変換ノードが警告の LED とブザーを鳴らします。',
    setup: setup([
      { kind: 'imu', name: 'body', parameters: {} },
      { kind: 'gps', name: 'gnss', parameters: { altitude: 80, fix: 'sbas' } },
      { kind: 'ultrasonic', name: 'down', parameters: { distance: 1.5 } },
      { kind: 'thermometer', name: 'battery', parameters: { temperature: 35 } },
      { kind: 'converter', name: 'overheat', parameters: { topic: '/thermometers/battery/temperature', threshold: 45, mode: 'above' } },
      { kind: 'led', name: 'warning', parameters: { topic: '/converters/overheat/output', color: 'orange' } },
      { kind: 'buzzer', name: 'warning', parameters: { topic: '/converters/overheat/output' } },
      { kind: 'bldc_motor', name: 'front_l', parameters: {} },
      { kind: 'bldc_motor', name: 'front_r', parameters: {} },
      { kind: 'bldc_motor', name: 'rear_l', parameters: {} },
      { kind: 'bldc_motor', name: 'rear_r', parameters: {} },
    ]),
  },
  {
    id: 'drive',
    title: '走行テスト',
    description:
      '柱のある部屋を、センサーの遅れ（0.2 秒）と加速の限界（0.5 m/s²）のある車体が走ります。下の「走行環境」タブで見てみましょう。安全制御の停止距離が 20 cm のままでは、止まりきれずに柱にぶつかります。停止距離を上げて「最初の位置に戻す」を押し、ぶつからない値を探してみましょう。見つけたら、「繰り返し試験」で、何回走らせてもぶつからないかを確かめましょう。',
    setup: setup([...ROVER_IN_ROOM, { kind: 'controller', name: 'safety_controller', parameters: { threshold: 20 } }]),
  },
  {
    id: 'own-control',
    title: '自分の制御を試す',
    description:
      '「走行テスト」と同じ部屋と車体で、安全制御がないので、開いただけでは走りません。下の「ノード作成」タブで、ひな形「近づいたら止まる」を追加しましょう。次に「走行環境」タブの「繰り返し試験」で「動かすもの」に my_stopper を選び、回数を 10 にして始めると、書いたとおりに走ります。コードの STOP_M を小さくして、どこからぶつかるかも試してみましょう。',
    setup: setup(ROVER_IN_ROOM),
  },
];
