# KaiRos System Specification

## 1. ROS 2 Topic & Node Definitions
センサーとモーターは実行中に追加・削除できる。`<name>` は各デバイスの名前（例: `front`, `left`）。

| Node Name | Role | Topic | Message Type | Payload Example |
| :--- | :--- | :--- | :--- | :--- |
| `/sensors/<name>` | Publisher | `/sensors/<name>/distance` | `std_msgs/msg/Float32` | `{"data": 25.0}` |
| `/safety_controller` | Sub / Pub | Sub: 全 `/sensors/*/distance`、全 `/ultrasonics/*/range`<br>Pub: 全 `/motors/*/cmd_vel`、全 `/diff_drives/*/cmd_vel` | `Float32`・`sensor_msgs/msg/Range` -> `Twist` | 最も近いセンサーの距離 <= 20.0 で `linear.x = 0.0`、それ以外は `0.5`。センサーが 0 台のとき、`/emergency_stop` が `true` のときは停止（4 章） |
| `/motors/<name>` | Sub / Pub | Sub: `/motors/<name>/cmd_vel`<br>Pub: `/motors/<name>/speed` | `Twist` -> `Float32` | `{"linear": {"x": 0.5, "y": 0, "z": 0}}` を受け、実際の速度 `{"data": 0.5}` を 10 Hz で送る。`linear.x` が NaN・inf の指令は無視する |
| `/switches/<name>` | Publisher | `/switches/<name>/pressed` | `std_msgs/msg/Bool` | パラメータ `pressed` を 10 Hz で送る（`{"data": true}`）。GUI のボタンで押す・離す |
| `/leds/<name>` | Subscriber | `/leds/<name>/on` | `std_msgs/msg/Bool` | `true` を受けている間だけ、パラメータ `color` の色で点灯する。点灯・消灯が変わるとログに出す |
| `/leds/<name>` | Publisher | `/leds/<name>/light` | `std_msgs/msg/ColorRGBA` | 出している光を 10 Hz で送る: 点灯中は `color` の色、消灯中は黒（r・g・b が 0）。`a` は 1。結線変更では動かない |
| `/thermometers/<name>` | Publisher | `/thermometers/<name>/temperature` | `std_msgs/msg/Float32` | パラメータ `temperature`（-20〜60 °C、既定 20）を 10 Hz で送る |
| `/light_sensors/<name>` | Publisher | `/light_sensors/<name>/illuminance` | `std_msgs/msg/Float32` | パラメータ `illuminance`（0〜1000 lx、既定 500）を 10 Hz で送る |
| `/ultrasonics/<name>` | Publisher | `/ultrasonics/<name>/range` | `sensor_msgs/msg/Range` | パラメータ `distance`（障害物までの距離。0〜5 m、既定 1.0）を 10 Hz で送る。`radiation_type` は ULTRASOUND、`field_of_view` は 15°、`min_range` 0.02 m・`max_range` 4.0 m、`header.frame_id` は `<name>_ultrasonic`。`min_range` より近いと `-inf`、`max_range` より遠いと `+inf`（REP 117）。rosbridge は JSON に inf がないため `null` で送る。安全制御は既定のトピックのあいだ自分で見つけて読み、m を cm に直して距離センサーと同じに扱う。`+inf` は障害物なし、`-inf` は近すぎるので止める、NaN は読まなかったことにする。トピックを変えたときは `extra_sensor_topics` に足せば、送り手の型を見て `Range` として読む。パラメータ `mount` に差動二輪の名前を入れると、その車体の縁から走行環境（`/world`）を測る（1.4 参照） |
| `/imus/<name>` | Publisher | `/imus/<name>/data` | `sensor_msgs/msg/Imu` | パラメータ `roll`・`pitch`・`yaw`（度）の傾きへ毎秒 90° で回りながら、10 Hz で送る。`orientation` はクォータニオン（x → y → z の順に回す）、`angular_velocity` は IMU 自身の軸での回る速さ（rad/s。止まると 0）、`linear_acceleration` は感じる加速度（止まっていると重力だけ。水平なら z が 9.81 m/s²）。3 つの共分散は対角だけ（向き (2°)²、角速度 0.02²、加速度 0.1²）。`header.frame_id` は `<name>_imu` |
| `/lidars/<name>` | Publisher | `/lidars/<name>/scan` | `sensor_msgs/msg/LaserScan` | 6 m × 4 m の仮想の部屋の真ん中で +x を向き、1° ごとに 360 本の距離を 10 Hz で送る（`angle_min` -π、`angle_increment` 1°、`range_min` 0.12 m・`range_max` 3.5 m、`scan_time` 0.1 s）。部屋には半径 0.25 m の柱が 1 本あり、パラメータ `obstacle_angle`・`obstacle_distance` の位置に立つ。`range_max` より遠い向き（部屋の四隅）は `+inf`。rosbridge は `null` で送る。`intensities` は空。`header.frame_id` は `<name>_laser`。パラメータ `mount` に差動二輪の名前を入れると、その車体の中心から走行環境（`/world`）を測る（1.4 参照） |
| `/gps/<name>` | Publisher | `/gps/<name>/fix` | `sensor_msgs/msg/NavSatFix` | パラメータ `latitude`・`longitude`・`altitude` の位置を 1 秒に 1 回送る。`status.service` は GPS。パラメータ `fix` で状態と確かさが変わる: `no_fix`（NO_FIX。位置は NaN、`position_covariance_type` は UNKNOWN）、`fix`（FIX。水平 ±3 m・垂直 ±5 m）、`sbas`（SBAS_FIX。±1 m・±2 m）、`gbas`（GBAS_FIX。±0.02 m・±0.05 m）。共分散は対角（east・north・up の分散）で、型は DIAGONAL_KNOWN。rosbridge は NaN を `null` で送る。`header.frame_id` は `<name>_gps` |
| `/color_sensors/<name>` | Publisher | `/color_sensors/<name>/color`, `/color_sensors/<name>/name` | `std_msgs/msg/ColorRGBA`, `std_msgs/msg/String` | 見ている色を 10 Hz で送る。ふだんは前にある物の色（パラメータ `color`）を見る。入力（`topic`）に光（`ColorRGBA`）が届いている間は、その光を見る。最後の光から 0.5 秒届かないと、前にある物に戻る。`name` には、いちばん近い色の名前（red / blue / green / yellow / orange / white / black）を送る |
| `/color_sensors/<name>` | Subscriber | `/color_sensors/<name>/input` | `std_msgs/msg/ColorRGBA` | 見る光。LED の `/leds/<name>/light` につなぐと、その LED の光を測る |
| `/converters/<name>` | Sub / Pub | Sub: `/converters/<name>/input`<br>Pub: `/converters/<name>/output` | `Float32` -> `Bool` | 入力を受けるたびに、しきい値以上（`mode: below` のときは以下）なら `true`、それ以外なら `false` を送る（変換ノード） |
| `/servos/<name>` | Sub / Pub | Sub: `/servos/<name>/angle`<br>Pub: `/servos/<name>/position` | `std_msgs/msg/Float32` | 受けた角度に腕を回す。0〜180° の外は端で止め、範囲を出るたびに 1 回警告する。NaN は無視する。起動時は 90°。腕の実際の角度を `/servos/<name>/position` に 10 Hz で送る（入力を結線変更しても、このトピックは動かない） |
| `/steppers/<name>` | Sub / Pub | Sub: `/steppers/<name>/steps`<br>Pub: `/steppers/<name>/joint_states` | `std_msgs/msg/Int32`<br>`sensor_msgs/msg/JointState` | 受けたステップ数（負なら逆向き）を、まだ回していないステップに足し、パラメータ `step_rate`（ステップ/秒）で 1 ステップ 1.8°（1 回転 200 ステップ）ずつ回す。位置を測るセンサーはなく、数えた角度（rad）と速度（rad/s）を関節 `<name>_joint` の JointState として 10 Hz で送る（オープンループ）。`effort` は空。`topic` を変えても JointState のトピックは変わらない |
| `/bldc_motors/<name>` | Sub / Pub | Sub: `/bldc_motors/<name>/command`<br>Pub: `/bldc_motors/<name>/joint_states` | `std_msgs/msg/Float64`<br>`sensor_msgs/msg/JointState` | 受けた速度の指令（rad/s。±100 に収め、NaN・inf は無視する）へ、パラメータ `max_acceleration`（rad/s²）より速くは変えずに近づく。測った速度（rad/s）と回った角度（rad）を関節 `<name>_joint` の JointState として 10 Hz で送る。`effort` は空。指令（command）と状態（state）は別のトピックで、加速のあいだは一致しない（ros2_control の考え方）。`topic` を変えても JointState のトピックは変わらない |
| `/linear_actuators/<name>` | Sub / Pub | Sub: `/linear_actuators/<name>/command`<br>Pub: `/linear_actuators/<name>/joint_states`, `/tf` | `std_msgs/msg/Float64`<br>`sensor_msgs/msg/JointState`<br>`tf2_msgs/msg/TFMessage` | 受けた位置（縮めきったところから何 m 出すか。0〜0.1 m のストロークに収め、NaN・inf は無視する）へ、パラメータ `speed`（m/s）でロッドを動かす。直動（prismatic）の関節 `<name>_joint` の位置（m）と速度（m/s）を JointState として、`base` → `<name>_body` → `<name>_rod`（ロッドの位置だけ x 方向にずれ、回らない）の座標系を `/tf` に、どちらも 10 Hz で送る。`effort` は空。`topic` を変えても JointState のトピックは変わらない |
| `/diff_drives/<name>` | Sub / Pub / Service | Sub: `/diff_drives/<name>/cmd_vel`<br>Pub: `/diff_drives/<name>/odom`, `/diff_drives/<name>/ground_truth`, `/diff_drives/<name>/joint_states`, `/tf`<br>Service: `/diff_drives/<name>/reset` | `geometry_msgs/msg/Twist`<br>`nav_msgs/msg/Odometry`<br>`sensor_msgs/msg/JointState`<br>`tf2_msgs/msg/TFMessage`<br>`std_srvs/srv/Trigger` | 二輪の走行ベース（車輪の間隔 0.3 m、半径 0.05 m）。`linear.x`（±0.5 m/s に収める）と `angular.z`（±2 rad/s。左が +）から左右の車輪の速さを決める。数でない値の指令は無視し、指令が 0.5 秒届かないと止まる。10 Hz で、車輪の回転から推定した位置（オドメトリ。座標系 `<name>_odom`、子 `<name>_base_link`、共分散は対角）を `odom` と `/tf` に、実際の位置と実際に動いた速さを `ground_truth` に、車輪 `<name>_left_wheel_joint`・`<name>_right_wheel_joint` の角度と速さを `joint_states` に送る。パラメータ `slip` の分だけ右車輪が滑り、オドメトリは実際の位置からずれる。`reset` で原点に戻る。走行環境（`/world`）があるあいだは、壁や柱に当たると止まる（1.4 参照）。`topic` を変えても出力のトピックは変わらない。安全制御はこの入力トピックを自分で見つけて指令を送る。安全制御やほかのノードが送っているあいだ、カードの「前進」「曲がる」と「停止」は使えず、「安全制御がこの入力トピックへ送っています」のように、送っているノードを表示する（2 つの送り手が同じトピックに交互に送ると、指令が入れ替わり続けるため）。そのノードを止めるか、入力トピックを付け替えると、手で動かせる。カードは、最後に指令を送ってから 2 秒で送り手をやめる |
| `/buzzers/<name>` | Subscriber | `/buzzers/<name>/on` | `std_msgs/msg/Bool` | `true` を受けている間だけ鳴る。鳴る・止まるが変わるとログに出す。GUI ではカードの表示で示す。カードの「音を出す」（既定はオフ、保存しない）を入れると、鳴っている間だけ Web Audio で 880 Hz の音を出す |
| `/world` | Publisher / Service | Pub: `/world/<差動二輪の名前>/clearance`<br>Service: `/world/start_run` | `std_msgs/msg/Float32`<br>`std_srvs/srv/Trigger` | 走行環境（1.4 参照）。車体の縁から最も近い壁か柱までの本当のすき間（m）を 10 Hz で送る。前回送ってからの最小値で、触れたら 0。`start_run` は、繰り返し試すための走行を 1 回始める |
| `/device_manager` | Service | — | `kairos_interfaces/srv/*` | センサー・モーター・スイッチ・LED・温度センサー・照度センサー・変換ノード・サーボ・ブザー・超音波距離センサー・カラーセンサー・IMU・LiDAR・GPS・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・走行環境 の起動と停止（1.2 参照） |
| `/graph_inspector` | Service | — | `kairos_interfaces/srv/GetGraph` | GUI が描くグラフを 1 回の呼び出しで返す（1.3 参照） |

- 安全制御はファンイン（複数センサー → 1 ノード）とファンアウト（1 ノード → モーターごとの別トピック）を担う。
- 安全制御は 0.5 秒ごとに ROS グラフを調べてデバイスを見つける。センサーは `/sensors/<name>/distance`（`Float32`、cm）か `/ultrasonics/<name>/range`（`sensor_msgs/msg/Range`、m）に Publisher があるあいだ、モーターはノード `/motors/<name>` が `/motors/<name>/cmd_vel` を購読しているあいだ、差動二輪はノード `/diff_drives/<name>` が `/diff_drives/<name>/cmd_vel` を購読しているあいだ有効とみなす（rosbridge や `ros2 topic echo` の購読はモーターとみなさない）。指令は 10 Hz で全モーターと全差動二輪に送る（差動二輪には `angular.z` が 0 の `Twist` なので、まっすぐ進む）。
- センサーのトピック（自動で見つけたものと `extra_sensor_topics`）は、送り手がいるあいだだけ購読し、送り手の型で読む（`Float32` は cm、`sensor_msgs/msg/Range` は m）。送り手がいないトピックや、ほかの型のトピックは購読しない。送り手の型が変わったら購読し直す。1 つのトピックに両方の型の送り手がいるときは、いま読んでいる型を読み続ける。購読できない型は読み飛ばし、読まない型があることをログに 1 回だけ出す（ほかのデバイスは動き続ける）。`/device_manager` はデバイスと安全制御を同じプロセスで動かしていて、同じプロセスの中では、購読しているトピックに別の型の Publisher を作れないため（先に購読していると、あとから付け替えたデバイスが送れなくなる）。
- 動くデバイス（ステッピングモーター・BLDC モーター・リニアアクチュエーター・IMU・DC モーター・差動二輪）は、前回からの経過時間で動く量を決める（`stopwatch.py`）。
- デバイス・安全制御・走行環境のタイマーと、経過時間（動く量、`sensor_timeout`、`cmd_timeout` など）は、システムの時計ではなく、戻ることも飛ぶこともない時計（`STEADY_TIME`、`time.monotonic()`）で計る（`steady.py`）。システムの時計が戻されても（NTP の補正など）、動き続け、止まるべきときに止まる。メッセージの時刻（`header.stamp`）はシステムの時計のまま。
- `topic` を変えると、新しい Publisher / Subscription を作ってから古いものを壊す。作れなかったときは古いほうを使い続け、エラーをログに書く（`topics.py`）。

### 1.1 Parameters (GUI からの操作手段)
GUI は rosbridge 経由で各ノードの `set_parameters` サービス（`rcl_interfaces/srv/SetParameters`）を呼び出してノードを操作する。

| Node | Parameter | Type | Default | 説明 |
| :--- | :--- | :--- | :--- | :--- |
| `/sensors/<name>` | `distance` | double | `50.0` | 距離センサーの値 (cm)。範囲 0.0〜100.0 外の値は拒否される。10 Hz で `/sensors/<name>/distance` に publish |
| `/safety_controller` | `enabled` | bool | `true` | `false` のとき安全停止を無効化し、距離に関係なく `cruise_speed` を送る |
| `/safety_controller` | `threshold` | double | `20.0` | この距離 (cm) 以下で停止する。NaN・inf は拒否する（`cruise_speed`・`sensor_timeout` も同じ。NaN との比較はいつも偽になり、止まらなくなるため） |
| `/safety_controller` | `cruise_speed` | double | `0.5` | 障害物がないときの `linear.x` |
| `/device_manager` | `initial_sensors` | string[] | `["front"]` | 起動時に作るセンサー |
| `/device_manager` | `initial_motors` | string[] | `["main"]` | 起動時に作るモーター |

### 1.2 Device Manager Services
`/device_manager` はセンサー・モーターのノードを自分のプロセス内で動かし（rclpy にはコンポーネントコンテナがないため、同じ executor に `add_node` / `remove_node` する）、次のサービスで追加・削除する。型は `ros2_ws/src/kairos_interfaces` で定義する。

デバイスのノードは `start_type_description_service: false` で作り、`~/get_type_description` サービスを持たせない。Jazzy の rclpy はノードを消してもこのサービスを ROS グラフから外さないため、消したデバイスごとに 1 つ残っていた。同じ名前のデバイスを何百回も作り直す（E2E がテストのたびに初期のデバイスを作り直す）と、新しく起動したプロセスがそのデバイスの最初の値を受け取るまで数秒以上かかるようになり、E2E 全体も回を重ねるごとに遅くなっていた。

| Service | Type | Request | Response |
| :--- | :--- | :--- | :--- |
| `/device_manager/add_device` | `kairos_interfaces/srv/AddDevice` | `kind` (`sensor` / `motor` / `switch` / `led` / `thermometer` / `light_sensor` / `converter` / `servo` / `buzzer` / `ultrasonic` / `color_sensor` / `imu` / `lidar` / `gps` / `stepper` / `bldc_motor` / `linear_actuator` / `diff_drive` / `controller` / `world`), `name` | `success`, `message` |
| `/device_manager/remove_device` | `kairos_interfaces/srv/RemoveDevice` | `kind`, `name` | `success`, `message` |
| `/device_manager/list_devices` | `kairos_interfaces/srv/ListDevices` | — | `sensors[]`, `motors[]`, `controllers[]`, `switches[]`, `leds[]`, `thermometers[]`, `converters[]`, `servos[]`, `buzzers[]`, `light_sensors[]`, `ultrasonics[]`, `color_sensors[]`, `imus[]`, `lidars[]`, `gps[]`, `steppers[]`, `bldc_motors[]`, `linear_actuators[]`, `diff_drives[]`, `worlds[]` |

- 名前は英小文字・数字・`_` の 1〜16 文字で、英小文字から始める。同じ種類で同じ名前は使えない。種類ごとに最大 8 台。`controller`（安全制御）と `world`（走行環境）だけは 1 つまでで、名前も `safety_controller` と `world` に決まっている。
- 失敗時は `success = false` と理由を `message` に返す。

### 1.3 Graph Inspector
`/graph_inspector/get_graph`（`kairos_interfaces/srv/GetGraph`）は、全ノードとその Publish / Subscribe トピック、全トピックの型、全サービスの型（`kairos_interfaces/msg/GraphService`）を 1 回で返す。rosapi の `/rosapi/node_details` は削除直後のノードを問い合わせるとクラッシュする（Jazzy）ため、GUI はこちらを使う。収集中に消えたノードは結果から外す。

- パッケージ: `ros2_ws/src/kairos_nodes`（`ament_python`）、`ros2_ws/src/kairos_interfaces`（`ament_cmake`、サービス・メッセージ定義）
- 起動: `ros2 launch kairos_nodes kairos.launch.py`（rosbridge_websocket :9090、rosapi、`/device_manager`（センサー・モーター・`/safety_controller` を同じプロセスで動かす）、`/graph_inspector`）
- rosbridge には認証がないので、`docker/docker-compose.yml` はポート 9090 を `127.0.0.1` にだけ公開する（ホストの IP を書かないと、Docker はすべてのネットワークインターフェースに公開し、同じネットワークのほかの端末からトピックの送信やサービスの呼び出しができてしまう）。
- この Mac のブラウザで開いた Web ページも `ws://localhost:9090` につなげる（WebSocket はページのサイトに縛られない）。そこで rosbridge は `kairos_nodes` の `rosbridge_websocket`（`kairos_nodes/rosbridge.py`）から起動し、ブラウザが送る `Origin` がアプリのページ（配布版の `file://`、開発モードの `http://localhost:<port>`）でない接続を 403 で断る。中身は `rosbridge_server` のノードそのままで、`check_origin` だけを差し替えている。`Origin` を送らないプログラム（`roslibjs` を Node.js で使う E2E など）は調べない。この Mac で動くプログラムは、もともと何でもできるため。
- コンテナは、コンソールやアプリで書いたノードとして学習者の入力をそのまま実行する。`docker/docker-compose.yml` で capability をすべて外し（`cap_drop: ALL`、`no-new-privileges`）、プロセス数（`pids_limit: 1024`）とメモリ（`mem_limit: 3g`）に上限を付ける。暴走したプログラムが Colima の VM ごと止めないようにするため。ユーザーは root のまま（録画のボリューム `/bags` が root の持ち物なので、変えると既存の録画に書けなくなる）。
- `/motors/<name>` は最新の `linear.x` を保持しログ出力する。`cmd_timeout`（既定 0.5 秒）のあいだ指令が来なければ、自分で `linear.x` を 0 にして警告をログに出す（4.2 参照）。実際に回っている速度（ウォッチドッグで止めたあとは 0）を `/motors/<name>/speed`（`std_msgs/msg/Float32`）に 10 Hz で送る。入力トピックを変えても、このトピックは変わらない。GUI のモーターカードは「実際の速度」として表示する。GUI のモーターアニメーションもこの速度で回す（1 秒届かないときは `/motors/<name>/cmd_vel` の指令で回す）。実際の速度は、`max_acceleration` より速くは変わらずに指令を追う（4.2 参照。既定の 0 は制限なし）。

### 1.4 走行環境 (`/world`)
`/world` があるあいだ、差動二輪は 6 m × 4 m の部屋（中央が原点で出発点、右が +x、上が +y）の中を走り、`mount` で載せた超音波距離センサーと LiDAR は、車体の本当の位置から壁と柱までを測る。起動時にはなく、`add_device`（`kind: world, name: world`）で足す。設計の理由と試算は [SIMULATION_SPEC.md](SIMULATION_SPEC.md) を参照。

- 車体は半径 0.18 m の円とみなす。壁や柱に触れるとその場で止まるが、向きは変わる。車輪は回り続けるので、`odom` だけが進んで `ground_truth` とずれる。離れる向きへは動ける。車体どうしは当たらない。
- 載せたセンサーは、`<車体>_base_link` から自分の座標系への変換を `/tf` に送る。超音波距離センサーは車体の縁に付き、15° の広がりの中でいちばん近い距離を送る。`distance`・`obstacle_angle`・`obstacle_distance` は使わない。
- 載せる先の車体がないあいだは何も送らない（安全制御は値が途切れたとみなして止まる）。`/world` がなければ何も映らず、`+inf` を送る。
- 走行環境に入るのは `/device_manager` が動かすデバイスだけで、`ros2 run` で別に起動したものは入らない。
- `clearance` は審判用の値で、実機では得られない。
- `/world/start_run` は、すべての差動二輪を出発点の近くに戻し、電源を入れ直したときのように始める: 止まっていて、指令はまだ届いておらず、オドメトリは 0。位置は x と y のそれぞれで ±`start_spread` の範囲でずらし、差動二輪と載せたセンサーのタイマーも 0〜0.1 秒ずつずらす。センサーが送るのを待っていた遅れた値は捨てる。差動二輪がなければ失敗を返す。ずらす理由は [TRIAL_SPEC.md](TRIAL_SPEC.md) の 2 章（ずらさないと、何度走らせてもほぼ同じ場所で止まり、ぎりぎりの失敗が見つからない）。`/diff_drives/<name>/reset` は、ちょうど原点へ戻すだけで、タイマーには触れない

| Node | Parameter | Type | Default | 説明 |
| :--- | :--- | :--- | :--- | :--- |
| `/world` | `pillars` | string[] | `["1.5, 0.0, 0.25"]` | 柱。1 本を `"x, y, 半径"`（m）と書く。8 本まで、半径 0.05〜0.5、中心が部屋の外にあるものは拒否する |
| `/world` | `start_spread` | double | `0.03` | `start_run` が出発点をずらす範囲（m、x と y のそれぞれで ±）。0〜0.1 の外は拒否する |
| `/ultrasonics/<name>`、`/lidars/<name>` | `mount` | string | `""` | 載せる差動二輪の名前。空なら載せない |
| `/ultrasonics/<name>` | `mount_angle` | double | `0.0` | 載せたときに見る向き（車体の正面から、度、左が +）。-180〜180 の外は拒否する |

## 2. GUI Layout
- **Menu**: 日本語のメニュー（macOS では「KaiRos」・ファイル・編集・表示・ウインドウ）。「ファイル」の先頭に、組み合わせの「組み合わせを開く…」（CmdOrCtrl+O）・「最近使った組み合わせ」・「組み合わせを保存…」（CmdOrCtrl+S）・「サンプルを開く」（サンプルごとの項目を並べたサブメニュー）を置く。これらはメインプロセスが IPC `setup:menu`（`{type: 'open' | 'save'}`、`{type: 'sample', id}` か `{type: 'recent', path}`）で画面に伝え、ROS とやり取りする画面側が実行する。「最近使った組み合わせ」は、保存か読み込みに成功したファイルを新しい順に 5 つまで並べ（ファイル名が同じものはフォルダ名も添える）、最後に「一覧を消す」を置く。一覧はアプリのユーザーデータのフォルダの `recent-setups.json` に残す。画面は IPC `setup:open-recent` でパスを渡して読むが、メインプロセスは一覧にあるファイルしか読まない。読めなかったファイルは一覧から外して、そう伝える。組み合わせのファイルは、ウインドウにドロップしても開ける。ドロップは preload スクリプトが受け、`webUtils.getPathForFile` で取ったパスを IPC `setup:open-dropped` でメインプロセスに渡して読む（開いたファイルは「最近使った組み合わせ」にも並べる）。ページの中で作ったファイルにはパスがないので読まない。ファイルをウインドウの上にドラッグしている間は、画面全体に「ここに落とすと組み合わせを開きます」と重ねて表示する（表示だけで、ドロップは受けない）。画面には読んだ結果だけを渡し、ファイルを決める手段は渡さない。ほかの項目は Electron の role を使い、標準の動作とショートカットはそのままにして、表示名だけを変える。ウインドウのタイトルと「KaiRos について」も KaiRos。メニューバーの太字の名前は macOS がバンドルの `CFBundleName` から出す。ビルドした `KaiRos.app` は electron-builder の `productName` で KaiRos になる。`make dev` は `node_modules` の `Electron.app` をそのまま動かすので、npm の `predev`（`app/scripts/dev-app-name.mjs`）がその `Info.plist` の `CFBundleName`・`CFBundleDisplayName` を KaiRos に書き換えて、アドホック署名をし直す（名前が同じなら何もしない。macOS 以外では何もしない）
- **Header**: Colima / ROS 2 の接続ステータス表示、起動・停止コントロール
- **Left Pane (Emulator)**:
  - デバイスの追加フォーム（種類と名前）。種類の名前は、カードの見出しと同じ具体的な名前にする。種類はグループに分けて並べる: 「モーター」（DC モーター・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪）、「センサー」（距離センサー・超音波距離センサー・IMU・LiDAR・GPS・温度センサー・照度センサー・カラーセンサー）、「その他」（スイッチ・LED・ブザー・変換ノード）。最初に選ばれているのは距離センサー
  - 距離センサーごとのスライダー（0cm 〜 100cm）と削除ボタン
  - 安全制御ノードの有効/無効トグル
  - 組み合わせの保存・読み込み（メニューの「ファイル」から。追加フォームの下には、最後の保存・読み込みの結果だけを表示する。ROS 2 につながる前に選ぶと、つながってから使うように表示する）
    - 保存: グラフにあるデバイス（種類と名前。安全制御と走行環境も含む）ごとに `list_parameters` と `get_parameters` で全パラメータを読み、JSON（`{"format": "kairos-setup", "version": 1, "devices": [{"kind", "name", "parameters"}]}`）にして、保存ダイアログで選んだ場所に書く。最初の候補は書類フォルダの `kairos-setup.json`、次からは最後に保存・読み込みしたファイル。`use_sim_time`・`start_type_description_service`・`qos_overrides.*`、値のないパラメータ、GUI が書けない型（整数・配列のうち文字列の配列以外）は保存しない
    - 読み込み: 開くダイアログで選んだファイル（1 MB まで）を検査し（形式・版・種類・名前の規則・重複・値の型）、問題があれば何も変えずに理由を表示する。問題がなければ、いまのデバイスを全部削除し、ファイルのデバイスを順に追加して、パラメータを `set_parameters` で戻す。安全制御は、ほかのデバイスのパラメータをすべて戻してから最後に追加する（途中の状態で車体やモーターが動き出さないように）。追加したばかりのノードがまだ答えないときは、少し待って試し直す。追加できないデバイス・設定できないパラメータがあっても残りを続け、最後にまとめて理由を表示する。終わったらカードを作り直し、戻したパラメータ（結線など）を読み直させる（グループの折りたたみも開いた状態に戻る）
    - サンプル: アームロボット（ステッピングモーターの台座・肩と肘のサーボ・直動の手。肘は手先の距離センサーにつなぐ）、自動運転車（差動二輪を安全制御が走らせ（安全制御が自分で見つけるので、結線は書かない）、前の距離センサーが 20 cm 以下で止める。変換ノードでブレーキランプ。LiDAR・GPS・IMU）、二足歩行ロボット（股と膝のサーボ 4 つ・胴体の IMU・足裏のスイッチと接地の LED）、搬送ロボット（差動二輪と安全制御・荷台の直動・床の色センサー・LiDAR・`/emergency_stop` の非常停止スイッチとブザー）、ドローン（BLDC モーター 4 つ・IMU・GPS・下向きの超音波・バッテリーの温度が 45 °C 以上で警告の LED とブザー）、走行テスト（走行環境と柱 1 本・加速の限界 0.5 m/s² の差動二輪・載せた遅れ 0.2 秒の超音波と LiDAR・停止距離 20 cm の安全制御。止まりきれずにぶつかるので、ぶつからない停止距離を探す）、自分の制御を試す（走行テストから安全制御を除いたもの。「ノード作成」で書いた制御を繰り返し試験で走らせる）。`src/emulator/samples.ts` に組み合わせのファイルと同じ形で持ち、読み込みと同じ手順で入れ替える。読み込んだら、そのロボットの作りと試すことを表示する
    - 読み込みで削除したデバイスのカードは、グラフが追いつくまで（グラフにそのデバイスがなくなるまで）表示しない。残すと、なくなったノードのパラメータを読みに行ってエラーを表示するため。削除できなかったデバイスは動いたままなので、カードも残す
    - ファイルの場所はメインプロセスがダイアログで決め、画面側はファイルの中身だけを受け渡す（IPC `setup:save`・`setup:open`）
  - DC モーターごとの回転アニメーション（`linear.x` に比例して回転速度が変化）と削除ボタン
  - カードは、データの流れの順に 3 つのグループに分けて並べる: 「送る側」（距離センサー・超音波距離センサー・IMU・LiDAR・GPS・温度センサー・照度センサー・カラーセンサー・スイッチ）→「加工する」（安全制御・変換ノード）→「受ける側」（DC モーター・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・LED・ブザー）。見出しには台数を表示し、押すとグループを折りたためる。折りたたんでもカードは動き続け、表示していた値を保つ。デバイスのないグループは表示しない。折りたたみの状態は保存しない
- **Right Pane (Visualizer)**:
  - React Flow によるノード・トピックグラフ（実際の ROS グラフから描画し、デバイスの増減に追従する）
  - グラフは、最初は全体が枠に収まる大きさで表示する（この自動の大きさは 1 倍まで、縮小は 0.1 倍まで）。デバイスが増えて横に広がっても、端が切れない。グラフの形が変わったとき（ノードやトピックの増減）と、枠の大きさが変わったとき（ウィンドウ・ミッションの欄）は、全体表示に戻る
  - グラフの右下に、表示を変えるボタンを置く: 拡大・縮小（1 回ごとに 1.2 倍。0.1〜2 倍）、全体表示、等倍（1 倍。ノードの文字が本来の大きさになる）と、いまの倍率（%）。ボタンは React Flow の `Controls` を使い、名前は日本語にする（`ariaLabelConfig`）。ホイールかピンチで拡大・縮小、ドラッグで移動、ダブルクリックで拡大もできる（React Flow の既定の操作）
  - 線を引いて結線する（Create Edge）: トピック（または、トピックを 1 つだけ Publish しているノード）の右の端子から、入力を持つデバイス（モーター・LED・ブザー・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・変換ノード・カラーセンサー）の左の端子へドラッグすると、受け手の `topic` パラメータをそのトピックに変える。受け手の入力は 1 つなので、元の線は消える
    - 型が合わない線（例: `Float32` のトピックから LED）は引かず、両方の型を示して理由を表示する。すでにある線、自分の出力を自分の入力につなぐ線も同じ
    - 安全制御は入力が複数あるため対象にしない（カードの「結線変更」で追加する）。出力トピックを変える操作も、カードの「結線変更」で行う
    - 結果（「つなぎました: … → …」または理由）はグラフの左下に表示し、グラフの余白をクリックすると消える。Emulator のカードの入力トピックの表示も追従する
  - メッセージ受信時にエッジ上をパケットが流れるアニメーション
  - エッジクリックで最新ペイロードと受信レート（Hz）、直近 30 秒の値の推移を表示するインスペクタ
  - ワークベンチの「走行環境」タブ（4.1 参照）。地図のための高さが要るので、「ノード作成」「launch」と同じく、グラフの分を狭めて広げる

### 2.1 GUI 実装メモ
- 通信層: `RosClient` インターフェース（`app/src/ros/types.ts`）で roslibjs（v2）を抽象化し、テストでは `FakeRosClient` を注入する。rosbridge (`ws://localhost:9090`) が切れた場合は 2 秒ごとに再接続する。
- 切断時のサービス呼び出し: 返事を待っている間に接続が切れると、再接続しても返事は届かない。roslibjs は何も知らせないので、`RosClient` が `ServiceConnectionLostError` で終わらせる（パラメータの読み書きも同じ。アクションのゴールは `ActionConnectionLostError`）。
  - 利用者の操作は「接続が切れました。…の結果は受け取れません。」と表示する。カードが自分で読んでいた値は、つながったときに読み直すので、何も表示しない。
  - 送る順番を待っていたスライダーや柱の値は捨てる。組み合わせの読み込みは、そこでやめてその旨を表示する（次につながるのは別のコンテナかもしれず、残りだけを追加しない）。
- Header: Colima/ROS 2 コンテナ状態（起動時に `ContainerManager.refresh()` で検出）と rosbridge 接続状態を別々に表示する。
- ROS グラフ: 接続中は `useRosGraph` が 1 秒ごとに `/graph_inspector/get_graph` を呼ぶ。rosbridge・rosapi・`/device_manager`・`/graph_inspector`・名前が `_` で始まるノードと、`/rosout`・`/parameter_events` は表示しない。グラフが変わらないあいだは同じオブジェクトを返し、再描画や再購読を起こさない。デバイスの追加・削除の直後にも取り直す。
- Emulator: センサー・モーターの一覧は ROS グラフのノード名（`/sensors/<name>`, `/motors/<name>`）から作る。スライダーは `/sensors/<name>` の `distance`、トグルは `/safety_controller` の `enabled` を `set_parameters` で更新する。ドラッグ中は送信中の要求が終わるまで最新値だけを保持して送る。接続時に `get_parameters` で現在値を読み込む。その答えが届く前にカードの操作や結線の変更（カードからでもグラフに線を引いてでも）があったときは、答えは変更前の値なので使わない。追加・削除は `/device_manager` のサービスを呼び、失敗理由を表示する。
- Visualizer: ノードとトピックを別ノードとして、最長経路の深さで列を決めて左→右に配置する（Publisher → Topic → Subscriber）。同じ列のノードは名前順に縦に並べ、中央揃えにする。グラフに含まれる全トピックを購読し、増減に合わせて購読を足し引きする。メッセージ 1 件ごとに、そのトピックの全エッジ上を 800ms かけてパケットが移動する。エッジまたはトピックノードのクリックでインスペクタに表示し、受信レートは直近 2 秒間の受信間隔から算出する。
- 値の推移（インスペクタ）: 全トピックのメッセージを直近 30 秒ぶん（1 トピック 3000 件まで）残し、選んだトピックの数値 1 つを折れ線にする。選ぶ前に届いた値も出る。
  - 候補は、メッセージの中の数値と真偽値（`linear.x`、`position[0]` のような名前）。`header` と、5 つ以上並ぶ配列（LiDAR の距離、共分散）は出さない。最初は `data` か `range`、なければ先頭の値を選び、選んだ値はトピックごとに覚える。数値のないメッセージ（色の名前など）ではグラフを出さない。
  - 1.5 秒より長く途切れたところと、値が `null`（範囲外など）のところで線を切る。真偽値は `true` / `false` の 2 段で描く。
  - 縦軸の違う値を 1 つのグラフに重ねない。「残して比べる」で残したグラフ 1 つと、いま選んでいるトピックのグラフを、同じ時間軸で上下に並べる（「外す」で消す）。マウスを重ねると、両方のグラフの同じ時刻の値を出す。
- 数値でない値: JSON には NaN と ±inf がないので、rosbridge は `null` で送る。メッセージの型（`ros/graph.ts`）では小数をすべて `RosFloat`（`number | null`）とし、計算と表示は `ros/numbers.ts` を通す。
  - カードは、届いた値が数値でないところに「値なし」と出す（まだ何も届いていないところは「—」、`Range` と `LaserScan` の距離は「範囲外」）。図には描かない。
  - 走行環境の図と試験は、数値でない位置や隙間を読み飛ばす（0 として扱うと「ぶつかった」になる）。`/tf` は、tf2 と同じように、数値でない値のある変換を捨てる。
- 表示の失敗: 描画中に例外が出ると、React は画面全体を消す。`ErrorBoundary` で Emulator・Visualizer・ミッションを分けて囲み、失敗した部分だけを、理由と「もう一度表示する」ボタンに置き換える。
- ウインドウの守り: ウインドウは `contextIsolation`・`sandbox` を有効にし、`nodeIntegration` を使わない。preload は `window.kairos`（コンテナでのコマンドやノードの実行を含む）をウインドウが表示するページに渡すので、ウインドウはアプリのページ以外を表示しない（`electron/windowSecurity.ts`）。
  - ほかのページへの移動（リンクのドロップや `location` の書き換え）とリダイレクトは止める。アプリのページ自身の再読み込みはできる。
  - 新しいウインドウは開かない（`window.open` は `null` になる）。
  - カメラ・マイク・位置情報・通知などの権限は、求められても与えない（アプリはどれも使わない）。
  - IPC は、アプリのページ（パッケージ版は `dist/index.html`、開発時は Vite の dev サーバーのオリジン）から届いたものにだけ答える。

## 3. Packaging (macOS 27)
- ROS 2 ノードは Docker イメージに組み込む（ビルドコンテキストはリポジトリルート、パッケージ版では `Resources/`）。そのため `docker/`・`ros2_ws/src/`・`.dockerignore` を `extraResources` に同梱する。Colima のマウント設定に依存しないよう、bind mount は使わない。
- `electron-builder` を使用し、`productName: "KaiRos"`, `appId: "com.local.kairos"`, `mac.identity: null`, `mac.hardenedRuntime: false` を設定してアドホック署名で `KaiRos.app` を生成する。
- `electronFuses` で、ほかのプログラムが `KaiRos.app` として自分のコードを動かす手段（`ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`、`--inspect`）を切り、`app.asar` 以外のコードを読まず、`app.asar` が書き換えられていたら起動しないようにする。`app/scripts/verify-dmg.sh` が DMG の中のアプリで確かめる。
- GitHub Actions は各 Action をコミット SHA で、`docker/Dockerfile` はベースイメージをダイジェストで指定する。更新は Dependabot（`.github/dependabot.yml`）がプルリクエストで出す。

## 4. Sandbox (v0.2)
追加仕様「自由な操作・実験機能」のうち、今回（v0.2）は次の範囲を実装する。名前のルールは v0.1 のものを引き継ぐ（センサーは `/sensors/<name>/distance`、モーターは `/motors/<name>/cmd_vel`。追加仕様の例にある `/sensor/distance` や `/cmd_vel` は、この名前に読み替える）。

### 4.1 今回実装する機能
| 機能 | 内容 | 学べること |
| :--- | :--- | :--- |
| 走行環境 | ワークベンチの「走行環境」タブで、`/world`（1.4 参照）の部屋を上から見た図で表示する。`/world` がなければ説明と「走行環境を始める」だけを出し、押すと `/world` を足して差動二輪をすべて出発点へ戻す。図には、柱（ドラッグと矢印キーで 0.05 m ずつ動かす）、車体の本当の位置（塗り。接触中は赤）とオドメトリの位置（破線の輪郭）、走った跡、載せた LiDAR の点、超音波の広がり（測った距離まで。範囲外なら出さない）を描く。車体ごとに、いまのすき間、「最初の位置に戻す」を押してからの最小のすき間と衝突の回数を出す（タブを閉じていても数える）。柱は数値の入力でも変えられ、8 本まで足せる。柱とセンサーの載せ方は 1 秒ごとにノードから読み直す | 実機を作る前に、遅れや減速があっても、ぶつからずに止まれる制御かを確かめる |
| 繰り返し試験 | 「走行環境」タブの下の欄で、`/world/start_run`（1.4 参照）を使って同じ走行を繰り返し、ぶつからずに止まれた回数を数える。車体（2 台以上のとき）、回数（既定 20、1〜100）、残すすき間（既定 0 cm、0〜100）、制限時間（既定 20 秒、5〜120）を決めて始める。「動かすもの」に「ノード作成」のノードを選ぶと、1 回ごとに起動し直して走らせる。合格の条件は「止まる」（既定）か「走り続ける」。結果は、合格・衝突・すき間不足・止まらない・止まった（走り続けるはずのとき）・指令が途切れたの 6 つ。「指令が途切れた」は、車体に指令が届かなくなって止まったとき（制御のノードが落ちたときなど）。合格数、最小のすき間の範囲、回ごとの表（走った距離つき）と、直近 5 回の試験を条件（制御（指令を送るノード）、停止距離、有効時間、1 つでも途切れたら止めるか、加速の限界、センサーの遅れ・ノイズ・欠測）つきで出す。すべて合格なら、その回数から言える失敗の割合の上限も出す。CSV で保存できる。実行中は、柱の操作と「最初の位置に戻す」を使えなくする。車体に指令を送るノードがないか、2 つ以上あるときは、理由を出して始めない。動き出さない、接続が切れた、途中で条件が変わったなどのときは、理由を出して中止する。判定の決まりと限界は [TRIAL_SPEC.md](TRIAL_SPEC.md)、自分のノードを試すときは [OWN_CONTROLLER_SPEC.md](OWN_CONTROLLER_SPEC.md) | ぎりぎりの設定を、数回止まれただけで安全と読み違えない いまの設定の読み取りと走行の開始は、3 秒待っても応答がなければ、その試験を理由（「いまの設定を読めません: 応答がありません」「走行を始められません: 応答がありません」）つきで止める（条件を変えて試すときと同じ） |
| 条件を変えて試す | 繰り返し試験の「変えるもの」で停止距離（`threshold`）か有効時間（`sensor_timeout`）を選び、「から」「まで」「きざみ」で 2〜20 通りの値を決めると、値ごとに決めた回数の繰り返し試験をする。合格の割合と 95% の確かさで言える範囲を図と表で出し、CSV で保存できる。終わったら（中止したときも）始める前の値に戻す。途中で人が別の値にしたときは中止して、その値を残す。詳しくは [SWEEP_SPEC.md](SWEEP_SPEC.md) | 制御の値の決め方。少ない回数の「全部合格」がどこまで言えるか |
| 走行の記録 | 「走行環境」タブの下の欄で、すべてのトピックを `ros2 bag` で記録し、`/replay` を前に付けたトピックに再生する。再生すると、記録した車体・通った跡・そのときの柱を部屋の図に水色で重ね、最小のすき間と衝突の回数を出す。条件と柱の位置は bag の `custom_data` に入れ、一覧に表示する。記録は名前付きボリューム `bags`（コンテナの `/bags`）に置くので、コンテナを止めても残る。1 回 10 分まで。詳細は [RECORDING_SPEC.md](RECORDING_SPEC.md) |
| 欠測 | 超音波距離センサーと LiDAR のカードの「欠測」（0〜100%）で、値を失わせる（`dropout`）。0 でないときだけ「途切れる長さ」（`dropout_duration`、0〜3.0 秒）と「失われた値」（`dropout_reading`、届かない / 何もないと読む）を出す。走行環境の図では、0.5 秒より古い LiDAR の点と超音波の広がりを薄く描く。繰り返し試験は、値が届くのを待って止まっている車体を「止まった」と数えないよう、途切れる長さだけ長く待つ。考え方と限界は [DROPOUT_SPEC.md](DROPOUT_SPEC.md) | 途切れがちなセンサーでもぶつからない停止距離と有効時間を探す |
| 載せる先 | 超音波距離センサーと LiDAR のカードで、載せる差動二輪を選ぶ（`mount`）。超音波は取り付ける向き（`mount_angle`）も変えられる。載せているあいだは障害物のスライダーを使えなくし、理由を出す。走行環境や載せる先の車体がないときも、その旨を出す | 測る値が車体の動きで変わることを見る |
| トピック送信ツール | ワークベンチの「トピック送信」タブから、任意のトピックへメッセージを送る。型は `std_msgs/msg/Float32`・`std_msgs/msg/Bool`・`geometry_msgs/msg/Twist` を入力欄（スライダー・チェック）で、その他の型を JSON で入力する。Float32 の欄が空か打ちかけ（`-` など）のあいだは、最後に読めた数を送る値として残す。単発送信と連続送信（1/5/10/20 Hz）、送信ログ（直近 20 件） | 制御ノードなしでモーターを動かす、偽のセンサー値を送り込む、同じトピックに Publisher が 2 つあると指令が混ざる |
| 手動送信ノードの表示 | GUI からの送信は rosbridge（`/rosbridge_websocket`）が Publish する。Visualizer はこのノードを「GUI 手動送信」として、Publish しているトピックだけを線で結ぶ（購読はグラフ表示用なので描かない）。送信をやめて 2 秒たつと GUI が Publisher を手放し、rosbridge がその約 1 秒後に破棄する（launch で `unregister_timeout` を既定の 10.0 秒から 1.0 秒に短縮） | ROS 2 では誰が送ったかではなくトピック名で繋がる |
| 複数 Publisher の警告 | Publisher が 2 つ以上あるトピックに「⚠ Publisher ×N」を表示する | 通信設計のルール（1 トピック 1 Publisher）の必要性 |
| 外部ノードの表示 | KaiRos が管理していないノード（`ros2 run` で起動したものなど）に「外部」バッジを付けて表示する（グラフは v0.1 から実際の ROS グラフを描いている） | DDS の自動発見 |
| 安全制御の停止・再起動（Kill） | `/safety_controller` も `/device_manager` 上で動かし、`kind: controller` で停止（削除）・起動（追加）できるようにする | 制御ノードが消えたときのフェイルセーフ |
| フェイルセーフ | 安全制御は `sensor_timeout`（既定 1.0 秒）より古いセンサー値を使わない。モーターノードは `cmd_timeout`（既定 0.5 秒）のあいだ指令が来なければ自分で停止し、GUI のモーター表示も同じ `cmd_timeout` で「信号なし（停止）」と表示する（`0` のときは表示しない）。`cmd_timeout` はモーターカードの「止まるまで」のスライダー（0〜5.0 秒、0.1 刻み）で変えられる | 送信元が急に消えたときの安全側の動作 |
| 非常停止 | 安全制御は `/emergency_stop`（`std_msgs/msg/Bool`）を購読し、`true` の間は `enabled` に関係なく全モーターを止める | 外付けのスイッチ（ESP32 など）でブレーキをかける仕組み |
| 結線変更（リマップ） | センサーの出力トピック・モーターの入力トピックを実行中に変えられる（パラメータ `topic`）。安全制御は自動で見つけたトピックに加えて、`extra_sensor_topics`・`extra_motor_topics`（string[]）に書いたトピックも使う。安全制御の結線変更の欄は、いまの 2 つの値を読み終えるまで入力できない（適用すると両方を書くので、読む前に入力すると、空の欄がもう一方の値を消してしまうため） | トピック名を合わせれば、相手のプログラムを知らなくても繋ぎ変えられる（疎結合） |
| しきい値の変更 | Emulator の安全制御カードで `threshold` をスライダーで変える。`sensor_timeout` も「有効時間」のスライダー（0.1〜5.0 秒、0.1 刻み）で変えられる | パラメータの動的変更 |
| 読んでいるセンサー | 安全制御カードに、安全制御が購読しているセンサーのトピック（グラフから、`Float32` と `sensor_msgs/msg/Range` のもの）を並べ、それぞれの型、届いた値（`Range` は m と cm に直した値、`Range` の `null` は「範囲外」、`Float32` の `null` は「値なし」）を出し、いちばん近いものに「最も近い」と付ける。それぞれの値が届いてからの時間を出し（0.5 秒未満は「いま」、それ以上は「2.3 秒前」のように 0.1 秒単位）、届いてから安全制御の `sensor_timeout` より時間がたった値は「古い（使っていない）」と表示して、「最も近い」の対象から外す（0.25 秒ごとに見直す）。切り替え「1 つでも途切れたら止める」（`stop_on_silence`）が入っているときは、「途切れている（止める）」「届いていない（止める）」と表示する。1 つもないときは、センサーがないと全モーターを止めることを出す | 型も単位も違うセンサーを、制御ノードが同じ物差しにそろえて比べる（ファンイン） |
| ダークテーマ | 想定画像に合わせた配色と、ヘッダーのノード数・トピック数の表示 | — |
| サービス呼び出し | ワークベンチの「サービス呼び出し」タブで、グラフにあるサービスを選び、リクエストを JSON で書いて呼び出す。レスポンスと呼び出しログ（直近 20 件）を表示する。`AddDevice`・`RemoveDevice` には例のリクエストを入れておく。どのノードにもあるパラメータ用・型情報用のサービス（`*/list_parameters`・`*/get_type_description` など）と、rosapi・rosbridge のサービスは一覧に出さない | Pub/Sub と違う、1 回の要求に 1 回の応答を返す通信 |
| アクション | ワークベンチの「アクション」タブで、グラフにあるアクションを選び、ゴールを JSON で書いて送る。実行中は届いたフィードバックの最新の値と件数を表示し、終わると結果と状態を表示する: 成功 (SUCCEEDED)・キャンセル (CANCELED)・中断 (ABORTED)。「キャンセル」で実行中のゴールを取り消せる。サーバーに断られたゴール（範囲外など）や、接続が切れて結果を受け取れないゴールは「失敗」と理由を表示する。実行中にサーボを削除すると、サーボはゴールを「中断」で終え、止まった角度を結果として返してから消える。結果を返さずにアクションがグラフから消え、3 秒たっても戻らないときは「失敗」として終える。ログは直近 20 件。アクションの一覧は、グラフのサービスのうち `<アクション名>/_action/send_goal` から作る。アクションが裏で使うサービスとトピック（`/_action/` を含む名前）は、サービスの一覧にもグラフにも出さない。通信は rosbridge の `send_action_goal` / `cancel_action_goal` を直接使う（roslibjs の `Action` は、キャンセル・中断を文字列のエラーとしてしか返さないため）。`RosClient.sendActionGoal` として抽象化し、テストでは `FakeRosClient` に差し替える。アクションサーバーを持つのはサーボ: `/servos/<名前>/move`（`kairos_interfaces/action/MoveServo`）。ゴールは `angle`（0〜180°。範囲外・NaN は拒否）と `speed`（度/秒。0 は既定の 60、負は拒否）。フィードバックは 20 Hz で `angle`（いまの角度）と `remaining`（残り）。結果は `angle`（止まった角度）。キャンセルするとその場で止まる。実行中に新しいゴールが来ると、前のゴールは中断になり、新しいゴールに従う。ゴールの実行中は、入力トピックの指令を無視する |
| 座標系 (tf) | ワークベンチの「座標系 (tf)」タブで、`/tf` と `/tf_static`（どちらも `tf2_msgs/msg/TFMessage`）に流れている座標系を表示する。「座標系の木」（親の下に子を字下げ）、「どこから」「どこを」で選んだ 2 つの座標系の間の変換（x・y は m、向きは度）、「上から見た図」（基準の座標系の x を右、y を上にして、各座標系の原点・x 軸（赤）・y 軸（緑）と親子を結ぶ線を描く）の 3 つ。最初は、最初の根の座標系から、最初の `_tip` の座標系を見る。親子の関係でつながっていない 2 つを選ぶと、その旨を表示する。変換は画面側で計算する（`src/ros/tf.ts`）: 両方の座標系から根まで親をたどり、基準側の逆変換と見る側の変換を合成する（tf2 の `lookup_transform` と同じ考え方）。デバイスは机の上に並んでいるものとして、平面（x・y と z 軸まわりの回転）だけを扱う。表示は 200 ms ごとに更新し、2 秒間流れてこない座標系は消す（サーボを削除したとき）。`/tf_static` の座標系は動かない座標系で、送り手ごとに一度しか流れないので、消さずに残し、木では名前のあとに「（固定）」を付ける。`/tf_static` は送り手が現れる前から購読していても、その一度の分を受け取れるよう、rosbridge に transient local の QoS を指定して購読する（rosbridge は、指定がないと購読を始めた時点の送り手に合わせて QoS を決めるため、あとから現れた送り手の分を取りこぼす）。接続が切れると全部消す。座標系を流すのはサーボ: 位置の報告と同じ 10 Hz で、`base` → `<名前>_arm`（腕の角度のぶん z 軸まわりに回転）→ `<名前>_tip`（腕の x 軸に沿って 0.1 m 先）を流す。すべてのサーボが同じ `base` の上に立つ。`/tf` と `/tf_static` は複数のノードが流すのが正常なので、「Publisher 重複」の警告の対象にしない |
| タイムライン | ワークベンチの「タイムライン」タブで、ノードの起動と終了を時刻つきで並べる。左に「ノードごとの帯」（動いていた間を帯で描く。動いているノードは緑で伸び続け、終わったノードは灰色）、右に「できごと」（時刻、最初の行からの秒数、稼働中・起動・終了、ノード名、役割: デバイス・制御・外部・基盤）。最初にグラフを見たときに動いていたノードは「稼働中」として並べる。グラフに出さない基盤のノード（`/device_manager`・`/graph_inspector`・`/rosbridge_websocket`・`/rosapi` など）も載せる（ROS が隠すノード（名前が `_` で始まるもの）は除く）。時刻は、アプリが変化に気づいた時刻（グラフは約 1 秒ごとに取得し、0.5 秒刻みで記録する）。できごとは直近 200 件。接続が切れている間は記録を止め、つながり直したら、切れる前に知っていたノードとの差を記録する。「クリア」で、いま動いているノードを最初の行としてやり直す。launch ファイルの中身と `ros2 launch` の出力は「launch」タブで見せる |
| launch | ワークベンチの「launch」タブで、ROS 2 コンテナの `ros2 launch kairos_nodes kairos.launch.py` が何を起動し、何を出力しているかを見せる。「起動したプロセス」は、launch 自身が書く行（`process started with pid [N]`、`process has finished cleanly`、`process has died [pid N, exit code X, …]`）から、プロセス名・pid・状態（動作中・終了・異常終了（終了コード））・起動と終了の時刻を表にする。コンテナを再起動すると前の回のログも残るので、最後に launch が開始した（`All log files can be found below …`）後のものだけを載せる。この行はログ全体から拾う（長く動かすと直近の行には残らないため）。「launch ファイル」は、コンテナの中にインストールされた実物（`/ros2_ws/install/kairos_nodes/share/kairos_nodes/launch/kairos.launch.py`）を読み取り専用で色付きで表示する。「launch の出力」は、`docker compose logs --follow` で直近 1000 行から追い、各行を時刻・プロセス・レベル・ロガー・本文に分けて表示する。プロセスとレベル（INFO・WARN・ERROR 以上。レベルのない出力は INFO とみなす）で絞り込め、「最新を追う」で末尾に付いていく。接続するたびに読み直し、接続が切れている間は、切れる前の表示を残す。取り込んでいる rosbridge の launch ファイル（XML）の中身は表示しない |
| パラメータ | ワークベンチの「パラメータ」タブで、`list_parameters` サービスを持つノードを選び、全パラメータの名前・型・値を表示する。bool はチェックボックス（すぐ反映し、拒否されたら元に戻す）、double・string・string[] は入力欄と「設定」ボタンで変える。string[] は 1 行に 1 要素を書く（柱 `pillars` の `"x, y, 半径"` のように、要素の中のカンマはそのまま使える）。その他の型は表示だけ。ノードが拒否した理由を表示する | `ros2 param` と同じ操作。ノードごとに設定値を持ち、実行中に変えられる |
| コンソール | ワークベンチの「コンソール」タブで、1 行のコマンドを ROS 2 コンテナの中で実行する。Main プロセスの `ContainerConsole` が `docker compose exec -T ros2 /kairos_entrypoint.sh setsid -w bash -c <ラッパー> kairos-console <コマンド行>` を起動し、出力（stdout と stderr）を届いた順に IPC（`console:output`）で Renderer へ送る。コマンド行は 1 つの引数としてコンテナ内の bash に渡すので、Mac 側のシェルは解釈しない（パイプや `;` はコンテナ内で働く）。同時に実行できるのは 1 つ。「停止」はコンテナ内のプロセスグループに SIGINT を送り（Ctrl+C 相当）、もう一度押すと SIGKILL を送る。docker クライアントを終了するだけではコンテナ内のコマンドが残るため、ラッパーが最初に出力するプロセスグループ ID を使う。ウインドウの再読み込みや終了でも実行中のコマンドを止める。出力は直近 10 万文字、履歴は 50 件まで保持し、↑↓ キーで呼び出せる。rosbridge に未接続の間は実行できない。コマンドごとに別のプロセスなので `cd` や変数は引き継がれず、標準入力は閉じている。Tab 補完と対話的なプログラム（`vim` など）は対象外 | `ros2` コマンドラインツールを、GUI の操作と見比べながら試せる |
| ノード作成 | ワークベンチの「ノード作成」タブで、Python のノードを書いて ROS 2 コンテナの中で実行する。Main プロセスの `PythonNodeManager` が名前ごとに `PythonNodeRunner` を 1 つ持ち、それぞれがコードを base64 にしてコンテナへ渡し、`/tmp/kairos_nodes/<名前>.py` に書き出して `python3` で起動する（コードの文字はシェルに解釈されない）。出力とエラーはその場に流し、「停止」で Ctrl+C 相当、もう一度押すと強制停止。名前は小文字で始まる英小文字・数字・`_`（40 文字まで）、実行できるコードは 64 KiB まで（それより長いコードも一覧と保存には残し、実行と繰り返し試験の開始だけを、長さを示して断る）。名前の違うノードは同時に動かせる（5 つまで。同じ名前は二重に起動できない）。出力と停止はノードごと。ウィンドウを閉じる・再読み込みすると、動いているノードはすべて止まる。ROS 2 のスタックと同じコンテナ・同じ権限で動く（コンソールタブと同じ範囲）。コンテナは Mac のフォルダをマウントしていないので、Mac 上のファイルには触れない。エディタは CodeMirror 6（Python の色分け、行番号、コロンのあとの自動インデント、Tab で 4 スペースのインデント）。コードには 6 桁の印（`codeMark`）を付けて表示し、繰り返し試験の条件にも残す。試験が使っているあいだは、変えたり動かしたりできない。`.py` への保存と、`.py` からの追加ができる。場所はメインプロセスの `NodeFiles` がダイアログで決め、画面側は名前とコードだけを渡す（IPC `node:save`・`node:open`）。64 KiB を超えるファイル、UTF-8 でないファイルは断る。ひな形は「送るだけ」「受けるだけ」「受けて加工して送る」「超音波の距離を cm に直す」「近づいたら止まる」「よけて走る」の 6 つで、一覧で選ぶと説明が出て、「ひな形から追加」を押すと、そのひな形のノードが一覧に増える（書いたコードは消えない）。名前が重なるときは `_2` のように番号が付き、コードの中の名前とトピック名も合わせて変わる。ノードは 10 個まで持てて、一覧で切り替える（実行中のものには ● が付く）。名前は一覧の中で重ならないようにする。「削除」は 2 回押すと消える（実行中のノードと最後の 1 つは消せない）。実行中はそのノードの名前とコードを変えられない。書いたノードは `localStorage`（キー `kairos.nodes.scripts`）に保存し、次に開いたときに戻す（壊れたデータや使えない項目は捨てる）。保存できなかったときは（容量の上限など）、閉じると消えることを知らせ、ファイルへの保存を勧める。出力は保存しない。ノード作成タブを開いている間は、ワークベンチが高くなる（ウィンドウの 60%、560px まで） | 自作ノードが他のノードとトピックでつながること。グラフには「外部」として現れる ノードが終わったという返事には、ノードが最後に出力した行（Main プロセスが出力の末尾 4096 文字から取る）を添える。出力は別の経路でウインドウに届き、返事より後になることがあるため、繰り返し試験が示す終了の理由はこの行を使う 出力（`node:output`）と実行の返事は別の経路でウインドウに届き、返事が先になることがあるので、Main プロセスは最後の出力のあとに終了の印（`node:ended`、呼び出しごとの合い言葉つき）を出力と同じ経路で送り、preload は返事と印の両方がそろってから（印は最長 2 秒待つ）実行の終了を伝える。コンソールのタブも同じ（`console:ended`） |

### 4.2 パラメータの追加
| Node | Parameter | Type | Default | 説明 |
| :--- | :--- | :--- | :--- | :--- |
| `/sensors/<name>` | `topic` | string | `~/distance` | 出力トピック。`~` はノード名に展開される（`/sensors/<name>/distance`）。不正な名前は拒否する。別の型のメッセージが流れているトピックも拒否する（全デバイスが 1 つのプロセスで動いていて、同じトピックに別の型でつなぐと例外になるため。理由に流れている型を書く）。この 2 つは、ほかのデバイスの `topic`・`input_topic`・`output_topic` も同じ |
| `/motors/<name>` | `topic` | string | `~/cmd_vel` | 入力トピック |
| `/switches/<name>` | `pressed` | bool | `false` | 押されているか。GUI のボタンが切り替える |
| `/switches/<name>` | `topic` | string | `~/pressed` | 出力トピック。`/emergency_stop` にすると非常停止ボタンになる |
| `/thermometers/<name>` | `temperature` | double | `20.0` | 温度（°C）。-20〜60 の外は拒否する |
| `/thermometers/<name>` | `topic` | string | `~/temperature` | 出力トピック |
| `/light_sensors/<name>` | `illuminance` | double | `500.0` | 明るさ（lx）。0〜1000 の外は拒否する |
| `/light_sensors/<name>` | `topic` | string | `~/illuminance` | 出力トピック |
| `/ultrasonics/<name>` | `distance` | double | `1.0` | 障害物までの距離（m）。0〜5 の外は拒否する。測れる範囲（0.02〜4.0 m）の外は ±inf を送る |
| `/ultrasonics/<name>` | `topic` | string | `~/range` | 出力トピック |
| `/imus/<name>` | `roll` | double | `0.0` | 目標のロール（x 軸まわり、度）。-180〜180 の外は拒否する |
| `/imus/<name>` | `pitch` | double | `0.0` | 目標のピッチ（y 軸まわり、度）。-90〜90 の外は拒否する |
| `/imus/<name>` | `yaw` | double | `0.0` | 目標のヨー（z 軸まわり、度）。-180〜180 の外は拒否する |
| `/imus/<name>` | `topic` | string | `~/data` | 出力トピック |
| `/lidars/<name>` | `obstacle_angle` | double | `0.0` | 柱のある向き（LiDAR の正面からの角度、度）。-180〜180 の外は拒否する |
| `/lidars/<name>` | `obstacle_distance` | double | `1.0` | 柱の中心までの距離（m）。0.5〜1.5 の外は拒否する（LiDAR に重ならず、部屋の中に収まる） |
| `/lidars/<name>` | `topic` | string | `~/scan` | 出力トピック |
| `/ultrasonics/<name>`、`/lidars/<name>` | `delay` | double | `0.0` | 測ってから送るまでの時間（秒）。0〜1.0 の外は拒否する。`header.stamp` は測った時刻のまま。送る順番は変わらず、`topic` を変えると待っている値は捨てる |
| `/ultrasonics/<name>`、`/lidars/<name>` | `noise` | double | `0.0` | 測った距離に足す正規分布の乱数の標準偏差（m）。0〜0.2 の外は拒否する。LiDAR は 1 本ごとに別の乱数。範囲の判定より前に足す |
| `/ultrasonics/<name>`、`/lidars/<name>` | `dropout` | double | `0.0` | 失われる値の割合。0〜1 の外は拒否する。遅れの前に失われ、途切れの長さを変えても割合は変わらない。考え方と測定の結果は [DROPOUT_SPEC.md](DROPOUT_SPEC.md) |
| `/ultrasonics/<name>`、`/lidars/<name>` | `dropout_duration` | double | `0.0` | 1 回に途切れる長さ（秒）。0 なら 1 回分ずつ。0〜3.0 の外は拒否する。途切れが続けて起きることもある |
| `/ultrasonics/<name>`、`/lidars/<name>` | `dropout_reading` | string | `none` | 失われた値の代わり。`none` は何も送らない。`clear` は「何もない」（`+inf`。LiDAR は 360 本とも）を送る。ほかは拒否する |
| `/gps/<name>` | `latitude` | double | `35.681236` | 緯度（度）。-90〜90 の外は拒否する |
| `/gps/<name>` | `longitude` | double | `139.767125` | 経度（度）。-180〜180 の外は拒否する |
| `/gps/<name>` | `altitude` | double | `40.0` | 高度（m）。-500〜9000 の外は拒否する |
| `/gps/<name>` | `fix` | string | `fix` | 測位の状態。`no_fix` / `fix` / `sbas` / `gbas` のほかは拒否する |
| `/gps/<name>` | `topic` | string | `~/fix` | 出力トピック |
| `/color_sensors/<name>` | `color` | string | `white` | 前にある物の色。red / blue / green / yellow / orange / white / black のほかは拒否する |
| `/color_sensors/<name>` | `topic` | string | `~/input` | 入力トピック（`ColorRGBA`）。LED の `/leds/<name>/light` にすると、その LED の光を測る |
| `/color_sensors/<name>` | `output_topic` | string | `~/color` | 出力トピック（`ColorRGBA`）。色の名前の `~/name` は動かない |
| `/converters/<name>` | `threshold` | double | `30.0` | 入力と比べる値 |
| `/converters/<name>` | `mode` | string | `above` | `above`: しきい値以上で `true`（暑い）。`below`: しきい値以下で `true`（近い・暗い）。ほかの値は拒否する |
| `/converters/<name>` | `topic` | string | `~/input` | 入力トピック（`Float32`）。温度センサー・照度センサー・距離センサーの出力にする |
| `/converters/<name>` | `output_topic` | string | `~/output` | 出力トピック（`Bool`）。LED の入力や `/emergency_stop` にする |
| `/servos/<name>` | `topic` | string | `~/angle` | 入力トピック（`Float32`）。距離センサーの出力にすると、距離に合わせて腕が動く |
| `/steppers/<name>` | `step_rate` | double | `100.0` | 1 秒に回すステップ数。1〜1000 の外は拒否する |
| `/steppers/<name>` | `topic` | string | `~/steps` | 入力トピック（`Int32`） |
| `/bldc_motors/<name>` | `max_acceleration` | double | `20.0` | 速度を変えられる速さ（rad/s²）。1〜500 の外は拒否する |
| `/bldc_motors/<name>` | `topic` | string | `~/command` | 入力トピック（`Float64`） |
| `/linear_actuators/<name>` | `speed` | double | `0.02` | ロッドが動く速さ（m/s）。0.001〜0.1 の外は拒否する |
| `/linear_actuators/<name>` | `topic` | string | `~/command` | 入力トピック（`Float64`） |
| `/diff_drives/<name>` | `slip` | double | `0.0` | 右車輪が滑って失う割合。0〜0.3 の外は拒否する |
| `/diff_drives/<name>` | `topic` | string | `~/cmd_vel` | 入力トピック（`Twist`）。既定のトピックのあいだは安全制御が自分で見つけて送る。DC モーターの入力（`/motors/<name>/cmd_vel`）にもつなげる |
| `/buzzers/<name>` | `topic` | string | `~/on` | 入力トピック（`Bool`）。スイッチや変換ノードの出力にする |
| `/leds/<name>` | `topic` | string | `~/on` | 入力トピック。スイッチの出力トピックにすると、スイッチで点灯する |
| `/leds/<name>` | `color` | string | `red` | 点灯したときの色。red / blue / green / yellow / orange / white のほかは拒否する。カードのプルダウンで変える |
| `/motors/<name>`、`/diff_drives/<name>` | `max_acceleration` | double | `0.0` | 速さが 1 秒に変われる量（m/s²）。加速にも減速にも、指令が途切れて止まるときにも効く。0 は制限なし。0〜5.0 の外は拒否する。差動二輪では左右それぞれの車輪の接地点の速さにかかり、`odom` と `joint_states` の速さは実際の車輪の速さになる |
| `/motors/<name>` | `cmd_timeout` | double | `0.5` | この秒数のあいだ指令が来なければ停止する（ウォッチドッグ）。`0` で無効。負の値、NaN・inf は拒否する |
| `/safety_controller` | `sensor_timeout` | double | `1.0` | この秒数より古いセンサー値は使わない |
| `/safety_controller` | `stop_on_silence` | bool | `false` | `true` なら、購読しているセンサーの 1 つでも、最後の値が `sensor_timeout` より古いか一度も届いていなければ、ほかのセンサーが遠くても停止する。`false` なら残りのセンサーだけで決める（[SILENT_SENSOR_SPEC.md](SILENT_SENSOR_SPEC.md)） |
| `/safety_controller` | `extra_sensor_topics` | string[] | `[]` | 自動で見つけるもの以外に購読する距離トピック。送り手が `Float32` なら cm、`sensor_msgs/msg/Range` なら m として読む |
| `/safety_controller` | `extra_motor_topics` | string[] | `[]` | 自動で見つけるもの以外に指令を送るトピック |
| `/device_manager` | `start_safety_controller` | bool | `true` | 起動時に安全制御を動かすか |

- パラメータ一覧は `list_parameters` → `get_parameters` で読む。rclpy は値のない（型だけ宣言した）パラメータが 1 つでも含まれると `get_parameters` に空の結果を返すため、そのときは 1 つずつ読み直し、値のないものの型は `describe_parameters` から取る。
- `/device_manager/add_device`・`remove_device` は `kind: controller`（名前は `safety_controller` のみ、1 台まで）も受け付ける。`list_devices` の応答に `controllers[]` を加える。
- モーターとして自動で見つけるのは、v0.1 と同じくノード `/motors/<name>` が `/motors/<name>/cmd_vel` を購読しているときだけ。差動二輪も同じく、ノード `/diff_drives/<name>` が `/diff_drives/<name>/cmd_vel` を購読しているときだけ（以前は `extra_motor_topics` に書いてつないでいた）。トピックを変えたモーター・差動二輪は `extra_motor_topics` に書くと再び繋がる。

### 4.3 今回は実装しないもの（次の段階）
| 機能 | 理由 |
| :--- | :--- |
| QoS の選択 | rosbridge 経由の送信では QoS を細かく指定できないため |

## 5. 学習ミッション (v0.4)
ヘッダーのモード表示（「Sandbox / 自由実験モード」）をボタンにし、押すと「Mission / 学習ミッション」に切り替える。ミッションのモードでは、ヘッダーの下にミッションの欄を出す。

### 5.1 ミッション
達成の判定は、実際の ROS グラフ（誰がどのトピックを Publish・Subscribe しているか）と、デバイスのトピックに流れているメッセージ、サーボのアクションの状態、`/tf_static` の座標系、ノードのパラメータの値、「サービス呼び出し」タブで届いた返事で行う。メッセージは受け取ってから 1 秒以内のものだけを使う（センサーと安全制御は 10 Hz で送るため、それより古いものは届かなくなったとみなす）。

| # | ミッション | 達成の条件 | 学べること |
| :--- | :--- | :--- | :--- |
| 1 | センサーを増やす | 安全制御が購読しているセンサーが 2 台以上 | DDS の自動発見 |
| 2 | 障害物の前で止める | 安全制御が動いていて、どれかのセンサーが 20 cm 以下、全モーターへの指令が 0 | センサー値（Float32）が指令（Twist）に変わる流れ |
| 3 | 非常停止をかける | 安全制御が動いていて、最後に届いた `/emergency_stop` が `true`、全センサーが 20 cm より遠く、全モーターへの指令が 0 | 別のノードからの Bool が制御の判断より優先する |
| 4 | 制御ノードなしで動かす | 安全制御がなく、GUI か外部のノードが Publish しているモーターのトピックに 0 以外の指令が届いている | モーターは送信元を気にせずトピックに従う。指令が途切れると止まる |
| 5 | つなぎ変える | 既定（`/sensors/<name>/distance`）以外のトピックに Publish しているセンサーがあり、安全制御がそのトピックを購読している | トピック名だけで繋がる疎結合 |
| 6 | スイッチで LED を点ける | スイッチが Publish しているトピックを LED が購読していて、そのトピックに届いた最新の値が `true` | 送る側と受ける側は同じトピック名のときだけ繋がる（Pub/Sub） |
| 7 | 暑くなったらランプを点ける | 温度センサーのトピックを購読している変換ノードが Publish しているトピックを LED が購読していて、そのトピックの最新の値が `true` | 途中のノードがデータを加工して次へ渡す（Float32 → Bool） |
| 8 | 距離に合わせて腕を動かす | 距離センサーが Publish しているトピックをサーボが購読していて、そのトピックに新しい値が届いている | 同じトピックを何台でも購読できる（1 対多の Pub/Sub） |
| 9 | 呼び鈴を鳴らす | スイッチが Publish しているトピックをブザーが購読していて、そのトピックに届いた最新の値が `true` | 受ける側を取り替えても、送る側はそのまま使える |
| 10 | 近づいたら警告を鳴らす | 距離センサーのトピックを購読している変換ノードが Publish しているトピックをブザーが購読していて、その最新の値が `true`、かつそのセンサーの最新の距離が 20 cm 以下 | 同じノードでも、パラメータ（条件としきい値）を変えれば別の働きをする |
| 11 | 自分のノードでモーターを動かす | 外部のノード（「ノード作成」タブで書いたものなど）が、距離センサーの Publish するトピックを購読し、モーターが購読しているトピックへ Publish していて、そのトピックに 0 以外の指令が届いている。ただし、そのトピックにほかの種類のノード（安全制御・GUI・デバイス）も Publish しているときは数えない | 自分で書いたノードも、デバイスと同じくトピック名だけで繋がる。安全制御も「受けて、加工して、送る」ノード 1 つにすぎない |
| 12 | 止まる距離を変える | 安全制御が動いていて、そのパラメータ `threshold` が 20 cm より大きく、非常停止がかかっておらず、全センサーが 20 cm より遠く、そのうち 1 台以上が `threshold` 以下で、全モーターへの指令が 0 | パラメータを変えると、動いているノードの振る舞いが、プログラムの書き換えも再起動もなしに変わる |
| 13 | サービスでセンサーを足す | ミッションのモードの間に「サービス呼び出し」タブから `/device_manager/add_device` を呼び出し、`success` が `true` で返ってきた距離センサー（`kind` が `sensor`）が、グラフにある | サービスは相手を決めて頼み、返事を 1 つ受け取る仕組み。「追加」ボタンも中で同じサービスを呼んでいる |
| 14 | 断られた返事を読む | 同じく `/device_manager/add_device` を呼び出し、`success` が `false` で返ってきた | 返事が来たことと、頼みが通ったことは別。返事の中身を見て、はじめて結果が分かる |
| 15 | アクションでサーボを動かす | サーボのアクション（`/servos/<name>/move`）の状態のトピック `/servos/<name>/move/_action/status`（`action_msgs/msg/GoalStatusArray`）に、ミッションが見ている間に「成功」（SUCCEEDED）で終わったゴールがある | アクションは時間のかかる仕事を頼む仕組み。途中経過（フィードバック）が届き、終わると結果が返る |
| 16 | アクションを途中で取り消す | 同じ状態のトピックに、ミッションが見ている間に「取り消し」（CANCELED）で終わったゴールがある | アクションは途中で取り消せる。頼まれた側は仕事を止めて「取り消し」で終える |
| 17 | 座標系を足す | `/tf_static` に、サーボの座標系（`<name>_arm`・`<name>_tip`）を親に持つ座標系がある | 座標系はどのノードからでも木に足せる。動かない座標系は `/tf_static` に一度だけ流す。親が動けば、足した座標系も一緒に動く |
| 18 | 自動運転車のブレーキを早める（サンプル「自動運転車」） | 安全制御が動いていて、非常停止がかかっておらず、すべての距離センサーが 20 cm より遠く、どれかが安全制御の `threshold` 以下。差動二輪がすべて止まる指令（`linear.x` が 0）を受けていて、距離センサーを読む変換ノード（条件が「以下で true」）が LED を点けている | 「止まる距離」は安全制御と変換ノードがそれぞれのパラメータで持つ。ノードは互いの設定を知らないので、値をそろえるのは作る人の仕事 |
| 19 | 赤い印で止まる（サンプル「搬送ロボット」） | 外部のノードが、いま赤（`red`）を見ているカラーセンサーの色の名前（`/color_sensors/<name>/name`、`std_msgs/msg/String`）を購読し、安全制御が購読しているトピックへ送っている。差動二輪がすべて止まる指令を受けている | 安全制御は Float32 の距離を受けるだけで、送り手を気にしない。標準の型を読んで変換するノードを挟めば、止める理由を増やせる |
| 20 | 4 つのプロペラを 1 つの指令で回す（サンプル「ドローン」） | BLDC モーターが 2 台以上あり、すべてが同じトピックを入力にしていて、どれも測った速さ（`/bldc_motors/<name>/joint_states` の velocity）が 10 rad/s 以上 | 受ける側の入力トピックをそろえれば、1 つのメッセージが全員に届く。指令を送っても、測った速さはすぐには追いつかない |
| 21 | 超音波距離センサーで止める | 既定（`/ultrasonics/<name>/range`）以外のトピックに Publish している超音波距離センサーがあり、安全制御がそのトピックを購読していて、その最新の `range`（m）が安全制御の `threshold`（cm、読めていないときは 20）以下。非常停止がかかっておらず、すべての距離センサーが `threshold` より遠く、全モーターへの指令が 0 | 超音波距離センサーは `sensor_msgs/Range` で m を、距離センサーは `Float32` で cm を送る。安全制御は送り手の型を見て読み方を変え、cm にそろえて比べる。トピック名だけでなく型も、送り手と受け手の約束 |
| 22 | 途切れたセンサーを使わない | GUI（rosbridge）が Publish しているトピックを安全制御が購読していて、その最新の値が安全制御の `threshold`（cm、読めていないときは 20）より遠く、届いてから安全制御の `sensor_timeout`（秒、読めていないときは 1.0）より時間がたっている。非常停止がかかっておらず、すべての距離センサーが `threshold` より遠く、全モーターへの指令が 0 | 安全制御は `sensor_timeout` より古い値を使わない。送り手が黙ったら、最後の値で走り続けずに止める（フェイルセーフ） |
| 23 | モーターが自分で止まる | あるモーターの `cmd_timeout` が既定の 0.5 秒より長く、そのモーターが購読しているトピックの最後の指令の `linear.x` が 0 でなく、届いてから `cmd_timeout` より時間がたっていて、モーター自身が報告する実際の速度（`/motors/<name>/speed`）が 0 | モーターのノードも、指令が途切れたら自分で止まる（ウォッチドッグ）。送り手の側だけでなく、受け手の側でも安全側に倒す |
| 24 | ぶつからない停止距離を見つける（サンプル「走行テスト」） | 10 回以上の繰り返し試験が最後まで進み、すべて合格。車体の加速の限界が 0.5 m/s² 以下（0 = 限界なしは除く）で、載せたセンサーのどれかの遅れが 0.2 秒以上 | 遅れと加速の限界から、止まるまでに進む距離を見積もる。1 回止まれただけでは、ぎりぎりかどうか分からない |
| 25 | 合格の割合が変わる境目を見る（同） | 停止距離を変える試験が最後まで進み、どの値も 3 回以上。ぶつかった回のある値と、すべて合格した値の両方がある | 少ない回数の割合には幅がある |
| 26 | 途切れるセンサーでも止まる（同） | 10 回以上の繰り返し試験が最後まで進み、すべて合格。停止距離が 60 cm 以下で、載せた超音波距離センサーのすべてが、30% 以上を 1 秒以上ずつ失う（「届かない」） | 途切れに気づくまでの時間は有効時間で決まる |
| 27 | 1 つでも途切れたら止める（同） | 安全制御の `stop_on_silence` が `true`。安全制御が読む超音波距離センサーに、途切れたものと、`threshold` より遠い値が届いているものの両方がある。非常停止がかかっておらず、差動二輪がすべて止まる指令を受けている | 残りのセンサーで代わりが務まらないなら、1 つでも途切れたら止める |

- `/emergency_stop` は安全制御が最後の値を保持するため、古い `true` でも有効とみなす。ただし、安全制御がグラフからいなくなったら、その値は忘れる（起動し直した安全制御は、非常停止がかかっていない状態で始まるため）。
- ミッション 4 は、安全制御を止めた直後に残っている安全制御の最後の指令で達成にならないよう、ほかのノードが実際に Publish しているトピックの指令だけを数える。
- ミッション 6・7 は、LED を点けているのがスイッチ（7 は温度センサーから読む変換ノード）であることをグラフで確かめる。トピック送信ツールで LED のトピックに `true` を送っても達成にならない。
- ミッション 9・10 も同じく、ブザーを鳴らしているのがスイッチ（10 は距離センサーから読む変換ノード）であることをグラフで確かめる。
- ミッション 10 は、変換ノードの条件を「以上で true」のままにすると遠いときにブザーが鳴るため、センサーの距離が 20 cm 以下であることも確かめる。
- ミッション 11 は、安全制御が同じトピックへ送っている間は、どちらの指令か区別できないので達成にしない。安全制御を止めるか、モーターの入力を自分のノードのトピックに変えると達成できる。
- ミッション 12 は、`threshold` の値そのものを読む（ミッションのモードの間、安全制御が動いていれば 1 秒ごとに読む）。`cruise_speed` を 0 にしても、障害物のない道でモーターへの指令は 0 になるが、それでは達成にしない。
- ミッション 13・14 は、「サービス呼び出し」タブで返事が届いた呼び出し（サービス・リクエスト・レスポンス）で判定する。サービスの呼び出しはグラフにもトピックにも現れないので、ほかのノードやコンソールの `ros2 service call` からの呼び出しは数えられない。「追加」ボタンで足したデバイスも数えない。モードを切り替えると、それまでの呼び出しは忘れる。
- ミッション 15・16 は、状態のトピックで最初に受け取ったメッセージの時点で、すでに終わっていたゴールを数えない。このトピックはあとから購読しても直近のゴールの状態をまとめて届けるので、ミッションのモードに入る前に終わったゴールで達成にならないようにする。
- ミッション 17 は、`/tf_static` に届いた座標系をすべてためて判定する（送り手ごとに別のメッセージで、一度だけ届くため、最新の 1 通だけでは足りない）。
- ミッション 18〜20 は、使うサンプルを持つ（`Mission.sample` にサンプルの id）。ミッションの欄に「サンプル「<名前>」を開く」ボタンを出し、ヒントの最初でも、このボタンかメニューの「ファイル」→「サンプルを開く」から開くように案内する。判定はサンプルの名前ではなく、グラフと流れているメッセージで行うので、自分で同じ組み合わせを作っても達成できる。
- ミッション 18 は、変換ノードの条件（パラメータ `mode`）も読む（ミッションのモードの間、変換ノードごとに 1 秒ごとに読む）。条件が「以上で true」だと、遠いときにランプが点いてしまうため。
- ミッション 19 で `/emergency_stop` に `true` を送る方法をヒントで勧めないのは、サンプルの非常停止スイッチがいつも `false` を送っていて、打ち消されるため。
- ミッション 22 は、安全制御の `sensor_timeout` も読む（ミッションのモードの間、安全制御が動いていれば 1 秒ごとに `threshold` と一緒に読む）。安全制御が購読している `Float32` のトピックのうち、距離センサーのものでないトピックも見て、GUI が送ったトピック（グラフで送り手が GUI のもの）の最後の値が届いた時刻と比べる。最後の値が `threshold` 以下（障害物で止まった）のとき、距離センサーが残っていてその値で止まっているときは、途切れたことで止まったとは言えないので達成にしない。
- ミッション 23 は、モーターごとに `cmd_timeout` を読み（ミッションのモードの間、1 秒ごと）、モーターが報告する実際の速度のトピックも見る。既定の 0.5 秒のままでは、ミッション 4 で安全制御を止めただけで条件を満たしてしまうので、0.5 秒より長くしたときだけ達成にする。最後の指令が 0（止まれと言われた）ときは、自分で止まったことにならないので達成にしない。
- ミッション 24〜26 は、「走行環境」タブの試験の結果で判定する。ミッションのモードの間に終わった試験だけを数え、中止した試験は数えない。条件は、試験を始めたときにノードから読んだ値（`TrialFacts`）を使う。ミッション 26 で LiDAR を数えないのは、安全制御が読まないため。
- ミッション 27 は、センサーの値が最後に届いてからの時間を安全制御の `sensor_timeout` と比べる。一度も届いていないセンサーは、`dropout` が 1 のときだけ途切れたものとする。足したばかりで、まだ届いていないだけのセンサーで達成になるのを防ぐため。
- LED・ブザーの入力トピックは `Bool` として読む。ただし、センサーやモーターのトピックに誤ってつないだ場合は、そのトピックの本来の型のまま読む。

### 5.2 画面
- ミッションを選ぶドロップダウン（「1. センサーを増やす」のように番号と名前を出し、達成したものには「（達成）」を付ける。27 個あるのでボタンを並べると何行も取るため、1 行に収める）、「‹ 前へ」「次へ ›」（達成したかどうかにかかわらず、ひとつ前・後のミッションを選ぶ。最初と最後では押せない）、達成数、「記録を消す」ボタンを 1 行に並べる。
- ドロップダウンの中は、スライド資料のミッション一覧と同じ章に分ける（`MISSION_GROUPS`）: トピックの基本（1〜5）、デバイスを組み合わせる（6〜10）、ワークベンチを使う（11〜17）、サンプルと応用（18〜23）。走行環境で試す（24〜27）の章は、スライド資料にはまだない。
- 選んだミッションの目標と、ヒント（「ヒントを見る」で 1 つずつ開く）を表示する。サンプルから始めるミッションには「サンプル「<名前>」を開く」ボタンを出す。押すと「いま動いているデバイスは、サンプルのデバイスと入れ替わります。」と「入れ替えて開く」「やめる」を出し、「入れ替えて開く」でメニューの「サンプルを開く」と同じ処理で開く（結果は Emulator の追加の欄の下に出る）。別のミッションを選ぶと、答えていない確認は消す。ファイルを扱えない環境（KaiRos のアプリの外）ではボタンを出さない。達成すると「達成！」と学べることを表示し、未達成のミッションがあれば「次のミッションへ」を出す。
- 判定は 0.25 秒ごとに行う。一度達成したミッションは、条件が崩れても達成のままにする。達成の記録は `localStorage`（キー `kairos.missions.completed`）に保存する。
