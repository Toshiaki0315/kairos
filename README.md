# KaiRos

macOS 上で ROS 2 の Pub/Sub 通信と仮想ハードウェア（IoT センサー・モーター）の連携を、目で見ながら学べるデスクトップアプリです。
ROS 2 は Colima 上の Docker コンテナで動き、アプリは rosbridge 経由でつながります。

![KaiRos の画面: 左の Emulator にセンサー2台・安全制御・モーター、右の Visualizer にノードとトピックのグラフと、トピック送信ツールを開いたワークベンチ](docs/images/kairos.png)

トピック送信ツールから `/motors/main/cmd_vel` に後退の指令（`linear.x = -0.3`）を送り続けているところです。グラフには GUI の送信元（`/rosbridge_websocket`）が現れ、安全制御と同じトピックに Publisher が 2 つあることを「⚠ Publisher ×2」で警告しています。モーターには両方の指令が混ざって届きます。

決められた動きを見るだけでなく、ノードを止めたり、トピックを繋ぎ変えたり、自分でメッセージを送り込んだりして、ROS 2 のシステムを組み立てて・壊して・直せる「砂場」として使えます。

## できること

- **ヘッダー**: ボタン1つで Colima と ROS 2 コンテナを起動・停止できます。コンテナと rosbridge の接続状態、グラフのノード数・トピック数、Publisher が重複しているトピックの数を表示します。
- **学習ミッション**: ヘッダーの「Sandbox / 自由実験モード」を押すと、ミッションのモードに切り替わります。「センサーを増やす」「障害物の前で止める」「非常停止をかける」「制御ノードなしで動かす」「つなぎ変える」「スイッチで LED を点ける」「暑くなったらランプを点ける」「距離に合わせて腕を動かす」「呼び鈴を鳴らす」「近づいたら警告を鳴らす」「自分のノードでモーターを動かす」「止まる距離を変える」「アクションでサーボを動かす」「アクションを途中で取り消す」「座標系を足す」、ロボットのサンプルを使う「自動運転車のブレーキを早める」「赤い印で止まる」「4 つのプロペラを 1 つの指令で回す」の 18 個の課題があり、実際のグラフと流れているメッセージから達成を自動で判定します。ヒントは 1 つずつ開けます。サンプルを使うミッションでは、ミッションの欄の「サンプル「<名前>」を開く」から、そのサンプルを開けます（いまのデバイスと入れ替わるので、開く前に確かめます）。達成すると、そのミッションで学べることを表示します。達成の記録はアプリを閉じても残ります。
- **Emulator（左ペイン）**
  - 距離センサー・超音波距離センサー・IMU・LiDAR・GPS・DC モーター・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・スイッチ・LED・温度センサー・照度センサー・カラーセンサー・変換ノード・サーボ・ブザーを、実行中に名前を付けて追加・削除できます。
  - カードは、データの流れの順に「送る側」「加工する」「受ける側」の 3 つのグループに分かれ、見出しを押すとグループごとに折りたためます。
  - センサーごとの距離スライダー（0〜100 cm）
  - 安全制御: 有効/無効、停止距離（しきい値）のスライダー、ノードの停止（Kill）と起動
  - `linear.x` に合わせて回るモーター。0.5 秒以上指令が来ないと「信号なし」と表示します。モーターのノード自体も、指令が途切れると自分で止まります（パラメータ `cmd_timeout`）。ノードが報告する実際の速度（`/motors/<name>/speed`）も表示するので、指令と実際の動きの違いが見えます。
  - スイッチ（押す・離すで `Bool` を送る）と LED（`true` を受けている間だけ点灯）。LED の色は、赤・青・緑・黄・オレンジ・白からカードで選べます。LED は出している光を `/leds/<名前>/light` に `std_msgs/ColorRGBA` で送ります（消灯中は黒）。
  - 温度センサー（-20〜60 °C のスライダー）と変換ノード（数値がしきい値以上、または以下なら `true` を送る。条件としきい値はカードで変えられます）
  - 照度センサー（0〜1000 lx のスライダー）。変換ノードの条件を「以下で true」にしてつなぐと、暗くなったら LED を点ける実験ができます。
  - 超音波距離センサー（障害物までの距離のスライダー、0〜500 cm）。ROS 2 の標準のメッセージ型 `sensor_msgs/Range` で送り、距離だけでなく、測り方（超音波）・測れる範囲（0.02〜4 m）・広がりの角度（15°）・座標系もカードに表示します。測れる範囲の外では `±inf` を送り、アプリには `null` で届く（JSON に inf がないため）ことも確かめられます。安全制御もこのセンサーを読み、m を cm に直して距離センサーと同じに扱います（`+inf` は障害物なし、`-inf` は近すぎるので停止）。
  - IMU（ロール・ピッチ・ヨーのスライダー）。ROS 2 の標準のメッセージ型 `sensor_msgs/Imu` で、向き（クォータニオン）・回る速さ（角速度）・感じる加速度と、それぞれの確かさ（共分散）を送ります。目標の傾きへ毎秒 90° で回るので、回っている間だけ角速度が出ることや、止まっていると加速度は重力だけ（水平なら z が 9.81 m/s²）であることを確かめられます。カードには、送られたクォータニオンから計算したロール・ピッチ・ヨーも出ます。
  - LiDAR（2D）。6 m × 4 m の仮想の部屋の真ん中で、1° ごとに 360 本の距離を `sensor_msgs/LaserScan` で送ります。部屋には柱が 1 本あり、カードのスライダーで向きと距離を変えられます。カードには、受け取った距離を点で描いた図と、点の数・角度の刻み（`angle_increment`）・正面の距離・範囲外の点の数が出ます。部屋の四隅は測れる距離（3.5 m）より遠いので `inf` になり、アプリには `null` で届きます。
  - GPS。緯度・経度・高度を入れて「位置を設定」で送り、測位の状態（測位できていない・単独測位・衛星からの補強つき・地上局からの補強つき）をプルダウンで選びます。`sensor_msgs/NavSatFix` で 1 秒に 1 回送り、状態（`status`）と位置の確かさ（`position_covariance`）が変わる様子を確かめられます（単独測位は ±3 m、地上局からの補強つきは ±2 cm）。測位できていないと位置は NaN になり、アプリには `null` で届きます。
  - カラーセンサー。ふだんは、カードで選んだ「前にある物の色」を測ります。入力トピックを LED の `/leds/<名前>/light` につなぐと、その LED の光を測ります（消灯中は黒）。測った色を `std_msgs/ColorRGBA` で、いちばん近い色の名前を `std_msgs/String` で送ります。
  - サーボ（受けた角度に腕を回す。0〜180°。アクション `/servos/<名前>/move` で、速さを決めてゆっくり回すこともできます。腕と腕の先の座標系を `/tf` に流します。カードには受けた指令と、サーボが報告する実際の角度を並べて表示します）とブザー（`true` の間だけ鳴る。ふだんはカードの表示だけで、カードの「音を出す」を入れると実際に音が出ます）
  - ステッピングモーター。ボタンでステップ数（±1・±50・±200）を `std_msgs/Int32` で送ると、1 ステップ 1.8°（1 回転 200 ステップ）ずつ、スライダーで決めた速さ（ステップ/秒）で回ります。位置を測るセンサーはなく、「何ステップ回したか」を数えた角度を `sensor_msgs/JointState` で送ります（オープンループ）。角度を受けてその角度へ回るサーボとの違いを確かめられます。
  - BLDC（ブラシレス）モーター。スライダーで速度の指令（rad/s）を `std_msgs/Float64` で送ると、加速の上限（rad/s²）より速くは変えずにその速さへ近づき、測った速度と回った角度を `sensor_msgs/JointState` で送ります。カードには、指令のトピックに届いた値と、実際の速さを並べて表示します。指令（command）と状態（state）は別のトピックで、すぐには一致しないこと（ros2_control の考え方）を確かめられます。
  - リニアアクチュエーター。スライダーでロッドの目標位置（0〜100 mm）を `std_msgs/Float64`（m）で送ると、決めた速さ（mm/s）でロッドが伸び縮みします。ロッドの位置を `sensor_msgs/JointState` で、`base` → `<名前>_body` → `<名前>_rod` の座標系を `/tf` で送ります。回らずに伸び縮みする直動（prismatic）の関節で、JointState の position が角度ではなく長さになることや、座標系タブでロッドの座標系が x 方向に動くことを確かめられます。
  - 差動二輪（走行ベース）。「前進」と「曲がる」のスライダーで `geometry_msgs/Twist` を送ると、左右の車輪の速さの差で進んだり曲がったりします。指令が 0.5 秒届かないと止まるので、動かしている間はカードが 0.1 秒ごとに送り直します。安全制御が動いていると、安全制御が差動二輪を見つけて走らせるので、カードからは動かせません（カードにそう表示します）。手で動かすときは、安全制御を止めるか、入力トピックを付け替えます。車輪の回転から推定した位置（オドメトリ）を `nav_msgs/Odometry` と `/tf`（`<名前>_odom` → `<名前>_base_link`）で、実際の位置を `ground_truth` で送ります。カードには 2 つの走った跡を重ねて描き、「右車輪の滑り」を上げると、オドメトリが実際の位置からずれていく様子（オドメトリの誤差）を確かめられます。「位置を戻す」で原点に戻ります。
  - 結線変更: センサー・超音波距離センサー・IMU・LiDAR・GPS・スイッチ・温度センサー・照度センサーの出力トピック、カラーセンサーの入力と出力、モーター・LED の入力トピック、変換ノードの入力と出力、サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・ブザーの入力を実行中に変えられます。安全制御には、自動で見つけるもの以外の入力・出力トピックを追加できます。
  - 組み合わせの保存・読み込み: メニューの「ファイル」→「組み合わせを保存…」（⌘S）で、いま動いているデバイスと、それぞれのパラメータ（結線・距離・色・しきい値など）を JSON ファイルに保存します。「組み合わせを開く…」（⌘O）でファイルを選ぶと、いまのデバイスを全部削除してから、ファイルのデバイスを追加してパラメータを戻します。送っている指令や走った位置のような、その場の動きは保存しません。読み込めなかったデバイスやパラメータがあれば、理由を表示して残りを読み込みます。
  - サンプル: 「ファイル」→「サンプルを開く」から、アームロボット・自動運転車・二足歩行ロボット・搬送ロボット・ドローンの組み合わせを開けます。ファイルと同じく、いまのデバイスと入れ替わります。開くと、そのロボットの作りと試すことを表示します。たとえば自動運転車は、前の距離センサーを 20 cm 以下にすると車体が止まってブレーキランプが点き、搬送ロボットは非常停止スイッチで車体が止まってブザーが鳴ります。
- **Visualizer（右ペイン）**
  - 実際の ROS グラフから、ノードとトピックの関係を React Flow のグラフで表示します。デバイスを増やしたり減らしたりすると、グラフも変わります。
  - グラフは最初、全体が枠に収まる大きさで表示します。文字が小さくて読みにくいときは、右下のボタンで拡大・縮小・等倍（文字が本来の大きさになる）・全体表示を切り替えられます。いまの倍率も表示します。ホイールやピンチでの拡大・縮小と、ドラッグでの移動もできます。
  - メッセージが届くたびに、エッジの上をパケットが流れます。
  - GUI から送ったメッセージの送信元は「GUI 手動送信」、KaiRos が起動していないノード（`ros2 run` で動かしたものなど）は「外部」として表示します。Publisher が 2 つ以上あるトピックには警告が付きます。
  - 線を引いて結線: トピックの右の端子から、モーター・LED・ブザー・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・変換ノード・カラーセンサーの左の端子へドラッグすると、その入力がそのトピックに変わります。型が合わない線は引けず、理由が表示されます。
- **ワークベンチ（グラフの下）**
  - インスペクタ: エッジかトピックをクリックすると、最新のメッセージの中身と受信レート（Hz）を表示します。「このトピックに送信」でトピック送信ツールに切り替わります。
  - トピック送信: 任意のトピックにメッセージを送ります。`Float32`・`Bool`・`Twist` は入力欄で、それ以外の型は JSON で書きます。単発送信と連続送信（1〜20 Hz）ができ、送信ログが残ります。
  - サービス呼び出し: グラフにあるサービスを選び、リクエストを JSON で書いて呼び出します。レスポンスと呼び出しログを表示します（例: `/device_manager/add_device` でセンサーを追加）。
  - アクション: グラフにあるアクションを選び、ゴールを JSON で書いて送ります。途中経過（フィードバック）、結果、終わり方（成功・キャンセル・中断）を表示し、実行中は「キャンセル」で取り消せます（例: サーボの `/servos/arm/move` に角度と速さを送ると、腕がその速さで回ります）。
  - 座標系 (tf): `/tf` と `/tf_static` に流れている座標系を、木・2 つの座標系の間の変換（位置と向き）・上から見た図で表示します（例: サーボの腕を回すと、`base` から見た腕の先 `arm_tip` の位置が変わります。リニアアクチュエーターのロッドを伸ばすと、`<名前>_rod` が x 方向に動きます）。`/tf_static` の動かない座標系には「（固定）」が付きます。
  - タイムライン: ノードが起動・終了した順を、時刻つきの一覧とノードごとの帯で表示します（例: センサーを追加すると「起動」、削除すると「終了」の行が増えます。グラフに出ない基盤のノードも並びます）。
  - launch: ROS 2 コンテナの `ros2 launch` が起動したプロセス（pid・動作中か・異常終了したか）、launch ファイルの中身、launch と各プロセスの出力を並べて表示します。出力はプロセスとレベルで絞り込めます（例: デバイスを追加すると、`device_manager` の行に「thermometer added」が流れます）。
  - パラメータ: ノードを選ぶと、全パラメータの名前・型・値を一覧にします。bool・double・string・string[] はその場で変えられ、ノードが拒否したときは理由を表示します。
  - コンソール: ROS 2 コンテナの中でコマンドを実行します（例: `ros2 topic list`、`ros2 topic echo /sensors/front/distance`）。出力はその場で流れ、動き続けるコマンドは「停止」で止めます。↑↓ キーで前のコマンドを呼び出せます。
  - ノード作成: Python で自分のノードを書き、ROS 2 コンテナの中で実行します。色分けと自動インデントのあるエディタで、ひな形（送るだけ・受けるだけ・受けて加工して送る）から始められます。ノードはいくつも書いて同時に動かせます。書いたノードはアプリに保存され、次に開いたときも残っています。出力とエラーはその場に流れます。起動したノードは、グラフに「外部」として現れます。

## 仕組み

```mermaid
flowchart TB
  subgraph App["KaiRos.app (Electron)"]
    UI["Renderer (React)<br/>Emulator / Visualizer"]
    Main["Main プロセス<br/>ContainerManager"]
  end
  subgraph VM["Colima VM"]
    Docker["Docker Engine"]
    subgraph C["ROS 2 Jazzy コンテナ（Docker Engine 上で動作）"]
      RB["rosbridge<br/>:9090"]
      DM["/device_manager<br/>/graph_inspector"]
      S2["/sensors/rear"]
      S1["/sensors/front"]
      SC["/safety_controller"]
      M1["/motors/left"]
      M2["/motors/right"]
    end
  end
  UI -- "WebSocket (roslibjs)" --> RB
  RB -. "追加・削除 / グラフ取得" .-> DM
  Main -- "colima start<br/>docker compose up / down" --> Docker
  S2 -- "/sensors/rear/distance" --> SC
  S1 -- "/sensors/front/distance" --> SC
  SC -- "/motors/left/cmd_vel" --> M1
  SC -- "/motors/right/cmd_vel" --> M2
```

図はセンサー2台・モーター2台の例です（起動直後はセンサー `front` とモーター `main` が1台ずつ）。

| ノード | 役割 | 動き |
| :--- | :--- | :--- |
| `/sensors/<name>` | Publisher | パラメータ `distance` の値を `/sensors/<name>/distance` に 10 Hz で送る |
| `/safety_controller` | Sub / Pub | 全センサー（距離センサーと超音波距離センサー）を購読し（ファンイン）、最も近い距離がしきい値（既定 20 cm）以下なら `linear.x = 0.0`、それ以外は `0.5` をモーター・差動二輪ごとのトピックに送る（ファンアウト）。センサーが1台もないとき、1 秒以上新しい値が来ないセンサーしかないとき、`/emergency_stop` に `true` が来たときは止める |
| `/motors/<name>` | Sub / Pub | `/motors/<name>/cmd_vel` を受け取り、速度が変わるとログに出す。実際の速度を `/motors/<name>/speed` に 10 Hz で送る |
| `/switches/<name>` | Publisher | パラメータ `pressed`（GUI のボタン）を `/switches/<name>/pressed` に 10 Hz で送る |
| `/leds/<name>` | Subscriber / Publisher | `/leds/<name>/on` に `true` が来ている間だけ、パラメータ `color` の色で点灯する。出している光を `/leds/<name>/light`（`std_msgs/ColorRGBA`）に 10 Hz で送る |
| `/thermometers/<name>` | Publisher | パラメータ `temperature`（GUI のスライダー）を `/thermometers/<name>/temperature` に 10 Hz で送る |
| `/light_sensors/<name>` | Publisher | パラメータ `illuminance`（GUI のスライダー）を `/light_sensors/<name>/illuminance` に 10 Hz で送る |
| `/ultrasonics/<name>` | Publisher | パラメータ `distance`（GUI のスライダー、m）を `sensor_msgs/Range` として `/ultrasonics/<name>/range` に 10 Hz で送る。測れる範囲（0.02〜4 m）の外は `±inf` |
| `/imus/<name>` | Publisher | パラメータ `roll`・`pitch`・`yaw`（GUI のスライダー、度）の傾きへ毎秒 90° で回り、`sensor_msgs/Imu` を `/imus/<name>/data` に 10 Hz で送る |
| `/lidars/<name>` | Publisher | 仮想の部屋を 1° ごとに測った 360 本の距離を、`sensor_msgs/LaserScan` として `/lidars/<name>/scan` に 10 Hz で送る。柱の位置はパラメータ `obstacle_angle`・`obstacle_distance`（GUI のスライダー） |
| `/gps/<name>` | Publisher | パラメータ `latitude`・`longitude`・`altitude`（GUI の入力欄）の位置を、`sensor_msgs/NavSatFix` として `/gps/<name>/fix` に 1 秒に 1 回送る。パラメータ `fix` で測位の状態と確かさが変わる |
| `/color_sensors/<name>` | Publisher / Subscriber | 前にある物の色（パラメータ `color`）か、入力 `/color_sensors/<name>/input` に届く光を、`/color_sensors/<name>/color`（`std_msgs/ColorRGBA`）と `/color_sensors/<name>/name`（`std_msgs/String`）に 10 Hz で送る |
| `/converters/<name>` | Sub / Pub | `/converters/<name>/input` の数値がしきい値（既定 30）以上なら `true`、未満なら `false` を `/converters/<name>/output` に送る。パラメータ `mode` を `below` にすると、しきい値以下で `true` |
| `/servos/<name>` | Sub / Pub | `/servos/<name>/angle` の角度（0〜180° に収める）に腕を回し、実際の角度を `/servos/<name>/position` に 10 Hz で送る |
| `/steppers/<name>` | Sub / Pub | `/steppers/<name>/steps`（`std_msgs/Int32`）で受けたステップ数を、パラメータ `step_rate` の速さで 1 ステップ 1.8° ずつ回し、数えた角度を `/steppers/<name>/joint_states`（`sensor_msgs/JointState`）に 10 Hz で送る |
| `/bldc_motors/<name>` | Sub / Pub | `/bldc_motors/<name>/command`（`std_msgs/Float64`、rad/s）の指令へ、パラメータ `max_acceleration` より速くは変えずに速さを近づけ、測った速度と角度を `/bldc_motors/<name>/joint_states`（`sensor_msgs/JointState`）に 10 Hz で送る |
| `/linear_actuators/<name>` | Sub / Pub | `/linear_actuators/<name>/command`（`std_msgs/Float64`、m）の位置へ、パラメータ `speed` の速さでロッドを動かし、ロッドの位置を `/linear_actuators/<name>/joint_states`（`sensor_msgs/JointState`）に、`<name>_body`・`<name>_rod` の座標系を `/tf` に、10 Hz で送る |
| `/diff_drives/<name>` | Sub / Pub / Service | `/diff_drives/<name>/cmd_vel`（`geometry_msgs/Twist`）で左右の車輪を回して進み、オドメトリを `odom`（`nav_msgs/Odometry`）と `/tf` に、実際の位置を `ground_truth` に、車輪を `joint_states` に 10 Hz で送る。パラメータ `slip` で右車輪が滑る。サービス `reset` で原点に戻る |
| `/buzzers/<name>` | Subscriber | `/buzzers/<name>/on` に `true` が来ている間だけ鳴る |
| `/device_manager` | Service | センサー・モーター・スイッチ・LED・温度センサー・照度センサー・変換ノード・サーボ・ブザー・超音波距離センサー・カラーセンサー・IMU・LiDAR・GPS・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・安全制御のノードを自分のプロセス内で起動・停止する |
| `/graph_inspector` | Service | GUI が描く ROS グラフを1回の呼び出しで返す |

安全制御は 0.5 秒ごとに ROS グラフを調べて、増えたセンサー・超音波距離センサー・モーター・差動二輪を自動で見つけます。センサーとモーターはパラメータ `topic` で、安全制御は `extra_sensor_topics`・`extra_motor_topics` で結線を変えられます。センサーのトピックは送り手がいるあいだだけ購読し、送り手の型（距離センサーの `Float32` か、超音波距離センサーの `Range`）で読むので、トピックを変えた超音波距離センサーもつなぎ直せます。
GUI のスライダーやトグルは、各ノードの ROS 2 パラメータを `set_parameters` サービスで書き換えます。デバイスの追加・削除は `/device_manager` のサービスを呼びます。詳しくは [docs/SPEC.md](docs/SPEC.md) を参照してください。

## 前提環境

- macOS 27（Apple Silicon / arm64）
- Node.js 22 以上
- Colima、Docker CLI、Docker Compose プラグイン

```bash
brew install colima docker docker-compose
```

Homebrew の `docker-compose` を `docker compose` として使うには、`~/.docker/config.json` にプラグインの場所を追加します（`brew info docker-compose` の案内を参照）。

```json
{
  "cliPluginsExtraDirs": ["/opt/homebrew/lib/docker/cli-plugins"]
}
```

Docker Desktop は使いません。Docker の接続先は常に Colima（`unix://$HOME/.colima/default/docker.sock`）です。
`docker` コマンドは Homebrew 以外の場所（Rancher Desktop の `~/.rd/bin` など）にあってもかまいません。アプリはログインシェルの `PATH` も読み込んでコマンドを探します。

## セットアップ

```bash
git clone git@github.com:Toshiaki0315/kairos.git
cd kairos/app
npm install
```

## 使い方

### アプリを起動する

開発モード（Vite の開発サーバーと Electron が起動し、コードを変更すると反映されます）。リポジトリのルートで実行します:

```bash
make dev
```

依存パッケージが入っていないとき（`package-lock.json` が変わったときも）は、先に `npm ci` を自動で実行します。

macOS のメニューバーに「Electron」ではなく「KaiRos」と出るように、開発モードは起動の前に `app/node_modules/electron` の `Electron.app` の名前（`Info.plist`）を KaiRos に書き換え、アドホック署名をし直します（`app/scripts/dev-app-name.mjs`。名前がすでに KaiRos なら何もしません）。`npm ci` で元に戻っても、次の `make dev` でまた書き換えます。

ビルドしたアプリを使う場合は、[ビルド](#ビルド) で作った `app/release/mac-arm64/KaiRos.app` を開きます。

### 操作の流れ

1. ヘッダーの「起動」を押します。Colima が止まっていれば自動で起動し、そのあと ROS 2 コンテナを起動します。
   - 初回はイメージのビルドに数分かかります。2回目以降は数秒です。
   - ROS 2 が動いていてもヘッダーの rosbridge 表示が「接続済み」になるまでは、Emulator を操作できません。
2. 距離スライダーを 20 cm 以下にすると、モーターが止まります。
3. Emulator 上部のフォームで種類と名前（例: 距離センサー `rear`、DC モーター `left`）を選んで「追加」を押すと、デバイスが増えます。どれか1台のセンサーが 20 cm 以下になると、全モーターが止まります。各カードの「削除」で減らせます。
   - 名前は英小文字・数字・`_` の 1〜16 文字で、英小文字から始めます。種類ごとに最大 8 台です。
4. 安全制御のトグルを外すと、障害物があってもモーターは回り続けます。
5. Visualizer のエッジかトピックをクリックすると、流れているメッセージと受信レートを確認できます。
6. ワークベンチの「トピック送信」で、自分でメッセージを送ってみます。例:
   - `/emergency_stop` に `Bool` の `true` を送ると、安全制御の設定に関係なく全モーターが止まります。`false` で解除します。
   - `/motors/main/cmd_vel` に `linear.x` を送り続けると、安全制御の指令と混ざってモーターが前進と後退を行き来します（Publisher の重複）。
   - `/sensors/front/distance` に `Float32` で 10 を送り続けると、偽のセンサー値で安全制御を試せます。
7. 安全制御の「停止（Kill）」を押すと、モーターに指令が届かなくなり「信号なし」になります。モーターのノードも 0.5 秒後に自分で止まり、カードの「実際の速度」が 0.00 になります（`docker logs kairos-ros2-1` にも警告が出ます）。「起動」で戻ります。
8. センサーの「結線変更」で出力トピックを `/my_custom_distance` に変えると、安全制御に値が届かなくなります。安全制御の「結線変更」で追加の入力トピックに同じ名前を書くと、再び繋がります。
9. ワークベンチの「サービス呼び出し」で `/device_manager/add_device` を選ぶと、例のリクエスト（センサー `rear` の追加）が入ります。「呼び出す」を押すとセンサーが増え、レスポンスに結果が表示されます。
10. 「パラメータ」で `/safety_controller` を選び、`threshold` を 60 にして「設定」を押すと、50 cm のセンサーでもモーターが止まります。`sensor_timeout` に 0 を入れると、ノードが拒否した理由が表示されます。
11. 「コンソール」で `ros2 topic echo /sensors/front/distance` と入力して「実行」を押すと、センサーの値が流れます。距離のスライダーを動かすと値が変わります。「停止」で止めます。`ros2 node list` や `ros2 topic info /motors/main/cmd_vel -v` も試せます。コマンドは 1 行ずつ別々に実行されるので、`cd` や変数は次のコマンドに引き継がれません。Tab 補完や `vim` のような対話的なプログラムは使えません。 「ノード作成」で「実行」を押すと、ひな形のノードが `/my_node/value` に数を送り始め、グラフに現れます。「ひな形」で「受けて加工して送る」を選んで「ひな形から追加」を押すと、距離が 30 cm 以下のときに `/my_converter/near` へ `true` を送るノードが一覧に増えます。前のノードを動かしたまま、こちらも「実行」できます。グラフでこのトピックから LED へ線を引くと、近づいたときに点きます。コードを書き換えて、もう一度実行できます（実行中は書き換えられません。書いたコードは、アプリを閉じると消えます）。
12. スイッチ `door` と LED `desk` を追加して、スイッチを押しても LED は点きません（トピック名が違うため）。LED の「結線変更」で入力トピックを `/switches/door/pressed` にすると、スイッチで点灯・消灯するようになります。スイッチの出力トピックを `/emergency_stop` にすれば、非常停止ボタンになります。
    「ファイル」→「組み合わせを保存…」で場所を選んで保存し、2 つとも削除してから「組み合わせを開く…」で同じファイルを選ぶと、結線したままのスイッチと LED が戻ります。
13. 温度センサー `room`・変換ノード `hot`・LED `desk` を追加し、変換ノードの入力を `/thermometers/room/temperature`、出力を `/leds/desk/on` にします。温度のスライダーを 30 °C 以上にすると LED が点きます。途中のノードが値を加工して（数値 → `true`/`false`）次へ渡す、3 段の流れです。
14. 照度センサー `window`・変換ノード `dark`・LED `desk` を追加します。変換ノードの条件を「以下で true」、しきい値を 100 にして、入力を `/light_sensors/window/illuminance`、出力を `/leds/desk/on` にします。明るさのスライダーを 100 lx 以下にすると LED が点きます（暗くなったら点く照明です）。
15. サーボ `arm` を追加して入力トピックを `/sensors/front/distance` にすると、距離のスライダーに合わせて腕が動きます（距離の値がそのまま角度になります）。カードの「指令」は受けた値、「実際の角度」はサーボが `/servos/arm/position` で報告する値です。ブザー `bell` の入力をスイッチの出力にすると、スイッチを押している間だけ鳴ります（ふだんは画面の表示だけです。カードの「音を出す」を入れると、実際に音が出ます）。変換ノードの条件を「以下で true」、しきい値を 20 にして、距離センサーとブザーの間につなぐと、近づくと鳴る駐車警告になります。 「アクション」で `/servos/arm/move` を選ぶと、例のゴール（30° まで、毎秒 30°）が入ります。「ゴールを送る」を押すと腕がゆっくり回り、フィードバックの件数が増えていき、着くと「成功」と結果が出ます。`speed` を小さくして送り、途中で「キャンセル」を押すと、腕はその場で止まります。`angle` を 200 にすると、サーボに断られて「失敗」になります。 「座標系 (tf)」を開くと、`base` → `arm_arm` → `arm_tip` の木と、`base` から見た腕の先の位置が出ます。腕を回すと x・y と向きが変わります。「どこから」を `arm_tip`、「どこを」を `base` にすると、逆向きの変換になります。
16. 「launch」を開くと、`ros2 launch` が起動した 4 つのプロセス（rosbridge・rosapi・`device_manager`・`graph_inspector`）と pid、右に launch ファイルの中身が出ます。launch ファイルの `Node(... executable='device_manager' ...)` が、表の `device_manager-3` になっています。温度センサーを追加すると、「launch の出力」に `device_manager` の「thermometer added」の行が流れます。「プロセス」で `device_manager-3` を選ぶと、そのプロセスの行だけになります。
17. ヘッダーの「Sandbox / 自由実験モード」を押すと、学習ミッションが始まります。課題を選び、困ったら「ヒントを見る」を押します。条件を満たすと「達成！」になり、次のミッションへ進めます。もう一度押すと自由実験モードに戻ります。
18. 「停止」を押すと ROS 2 コンテナを止めます。追加したデバイスは残らず、次の起動では最初の構成に戻ります。他の作業に影響しないよう、Colima 自体は止めません。
19. アプリを終了すると（Cmd+Q）、ROS 2 コンテナを止めます。Colima を KaiRos が起動していた場合は「Colima も終了しますか？」と確認し、「Colima は終了しない」を選ぶと Colima は動かしたままにします。自分で起動しておいた Colima には手を付けません。

### ROS 2 バックエンドだけを使う

アプリを使わずに、コマンドで ROS 2 を起動・停止することもできます。以下はリポジトリのルートで実行します。

```bash
# 起動（rosbridge: ws://localhost:9090）
docker compose -f docker/docker-compose.yml up -d --build

# 停止
docker compose -f docker/docker-compose.yml down
```

コンテナの中から、デバイスをコマンドで追加・削除することもできます。

```bash
docker compose -f docker/docker-compose.yml exec ros2 bash -lc 'source /ros2_ws/install/setup.bash && ros2 service call /device_manager/add_device kairos_interfaces/srv/AddDevice "{kind: sensor, name: rear}"'
```

```bash
docker compose -f docker/docker-compose.yml exec ros2 bash -lc 'source /ros2_ws/install/setup.bash && ros2 service call /device_manager/remove_device kairos_interfaces/srv/RemoveDevice "{kind: sensor, name: rear}"'
```

## テスト

開発は TDD で進めています（テストを先に書き、失敗を確認してから実装します）。

```bash
# アプリのユニットテスト・コンポーネントテスト（Vitest）
cd app
npm test

# 変更を監視して自動で再実行
npm run test:watch

# ESLint（TypeScript と React のフックの規則）。警告も 0 件でなければ失敗します。CI でも実行します
npm run lint
```

```bash
# ROS 2 ノードのテスト（pytest）。リポジトリのルートで、Colima を起動した状態で実行
docker compose -f docker/docker-compose.yml run --rm --build ros2 pytest /ros2_ws/src
```

ROS 2 のテストには、Python のコードの書き方の検査（flake8）も入っています。ROS 2 で標準の `ament_flake8` を使い、1 行 99 文字まで、import は Google スタイルの順に並べます。設定は `ros2_ws/src/kairos_nodes/flake8.ini` にあります。

GitHub Actions でも、`main` への push と pull request のたびに、両方のテストと下の E2E テストが実行されます。

### E2E テスト

実際のアプリを起動し、動いている ROS 2 スタックを相手に、画面を操作して確かめるテストです（Playwright）。ROS 2 スタックを起動してから、リポジトリのルートで実行します。

```bash
docker compose -f docker/docker-compose.yml up -d --build
```

```bash
make e2e
```

アプリをビルドしてから、次の場面を順に確かめます。

- デバイスの追加・削除に、カードとグラフがついてくる
- トピック送信で `/emergency_stop` を送ると、モーターが止まり、解除で動き出す
- `cmd_vel` に連続送信すると「⚠ Publisher ×2」が出て、止めると消える
- 安全制御を停止するとモーターが「信号なし」になり、モーターのノードが報告する実際の速度も 0 になる。起動すると動き出す
- しきい値を 60 cm にすると、50 cm のセンサーでモーターが止まる
- スイッチを押しても LED は点かず、LED の入力をスイッチのトピックにつなぐと点灯・消灯する
- スイッチの出力を `/emergency_stop` にすると、押している間モーターが止まる
- 温度センサー → 変換ノード → LED とつなぐと、35 °C で点灯し、しきい値を 40 にすると消灯する
- 照度センサー → 変換ノード（以下で true）→ LED とつなぐと、50 lx で点灯し、500 lx で消灯する
- 超音波距離センサーが `sensor_msgs/Range` を送り、カードに距離と測り方が出る。15 cm にすると安全制御がモーターを止め、範囲外では前進させる。測れる範囲の外（450 cm）では「範囲外」になる
- IMU のロールを 90° にすると、回っている間は角速度が出て、着くとクォータニオンが (0.7071, 0, 0, 0.7071)、加速度が y 9.81 m/s² になる
- LiDAR が 360 本の距離を送り、柱が正面 1 m にあると正面は 0.750 m、四隅の 12 本は範囲外になる。柱を 90° に動かすと正面は壁の 3.000 m になる
- GPS が東京駅あたりを単独測位（±3 m）で送り、位置を変えるとその位置になる。地上局からの補強つきにすると ±0.02 m、測位できていないにすると位置なし（null）になる
- ステッピングモーターに +50 ステップ送ると、180°/s で回って 90.0°（50 ステップ）で止まる。速さを上げて -201 ステップ送ると、0° を越えて -151 ステップまで戻る
- BLDC モーターに 60 rad/s を指令すると、指令はすぐに届くが、実際の速さは加速の上限（20 rad/s²）で遅れて追いつき、「指令どおり」になる。加速の上限を上げて止めると、すぐに 0 rad/s になる
- リニアアクチュエーターに 40 mm を送ると、ロッドが 20 mm/s で伸びて「目標どおり」になり、座標系タブで `base` から見た `lift_rod` が x = 0.040 m になる。速さを上げて縮めると、0 mm に戻る
- 差動二輪は、安全制御が見つけて 0.5 m/s で走らせる（カードからは動かせない）。安全制御を止めると手で動かせる。0.3 m/s で進めると、車輪が左右とも 6 rad/s で回り、オドメトリと実際の位置が一致する。止めるとその場にとどまり、座標系タブに `rover_odom` → `rover_base_link` が出る。右車輪の滑りを 30 % にして進めると、実際の向きが右にずれてオドメトリの誤差が出る。「位置を戻す」で原点に戻る
- メニューが日本語になっている（macOS では先頭が「KaiRos」）。「ファイル」に「組み合わせを開く…」「組み合わせを保存…」「サンプルを開く」がある
- スイッチと、スイッチにつないだ LED を保存して削除し、読み込むと、結線したまま戻る。全種類のデバイスを並べても、問題なく保存・読み込みできる
- カラーセンサーは前にある物の色を測り、LED の光につなぐと、消灯中は黒、点灯中は LED の色（色を変えるとその色）を測る
- サーボは指令がなくても実際の角度（90°）を報告し、入力を距離センサーの出力にすると、スライダーに合わせて指令と実際の角度が変わる
- ブザーの入力をスイッチの出力にすると、押している間だけ鳴る
- ブザーの「音を出す」を入れたり外したりしても、エラーにならず表示は変わらない
- Emulator のカードが「送る側」「加工する」「受ける側」の順に並び、折りたたんだグループの LED も動き続ける
- グラフでスイッチのトピックから LED へ線を引くと、LED がスイッチにつながり、カードの表示も変わる
- 型の違うトピックから LED へ線を引くと、理由が出て結線は変わらない
- デバイスを追加しても、グラフの全体が枠の中に収まる
- グラフの右下のボタンで拡大・縮小・等倍（100%）・全体表示ができ、等倍では広いグラフが枠からはみ出す
- 距離センサー → 変換ノード（以下、20 cm）→ ブザーとつなぐと、15 cm で鳴り、50 cm で止まる（駐車警告）
- センサーの結線を変えると止まり、安全制御の追加の入力トピックにつなぐと動き出す
- ミッション: センサーを追加すると 1 つ目が達成になり、再読み込みしても記録が残る
- ミッション: 障害物がないときに非常停止をかけると達成になる
- ミッション: 安全制御を止めただけでは達成にならず、自分で指令を送り続けると達成になる
- ミッション: スイッチを押しただけでは達成にならず、LED をスイッチのトピックにつなぐと達成になる
- ミッション: 温度センサー → 変換ノード → LED とつなぎ、30 °C 以上にすると達成になる
- ミッション: サーボの入力を距離センサーのトピックにすると達成になる
- ミッション: スイッチを押しただけでは達成にならず、ブザーをスイッチのトピックにつなぐと達成になる
- ミッション: 変換ノードが「以上で true」のままでは達成にならず、「以下で true」・しきい値 20 にして 15 cm まで近づけると達成になる
- ミッション: ノード作成タブで書いた、センサーを読んでモーターへ指令を送るノードは、安全制御が同じトピックへ送っている間は達成にならず、安全制御を止めると達成になる（近づくとモーターが止まる）
- ミッション: 30 cm の障害物では既定の threshold（20 cm）のまま走り続け、コンソールで `ros2 param set /safety_controller threshold 40.0` を実行するとモーターが止まって達成になる
- ミッション: アクションタブでサーボへ送ったゴールが成功すると達成になる（ミッションのモードに入る前に終わったゴールでは達成にならない）
- ミッション: ゆっくり動くゴールを送って途中で「キャンセル」を押すと達成になる
- ミッション: コンソールで `static_transform_publisher` を動かし、サーボの腕の先に `gripper` を足すと達成になり、座標系タブの木で `arm_tip` の下に「gripper（固定）」が現れる
- ミッション: 達成数と「記録を消す」が、ミッションのボタンと同じ 1 行目に並ぶ
- サービス呼び出しタブで `/device_manager` のサービスを呼ぶと、デバイスの一覧・追加・削除ができ、失敗したときは理由が出る
- アクションタブでサーボにゴールを送ると、フィードバックが届き、腕が回って「成功」と結果が出る
- アクションタブで実行中のゴールをキャンセルすると、サーボがその場で止まる
- アクションタブで範囲外の角度を送ると、断られて「失敗」になる
- 座標系タブに、サーボを追加すると `base` → `arm_arm` → `arm_tip` が現れ、腕を回すと腕の先の位置が変わる
- 座標系タブから、削除したサーボの座標系が消える
- サーボが 2 台あっても、`/tf` に「Publisher 重複」の警告が出ない
- タイムラインタブに、動いているノードが並び、センサーを追加・削除すると「起動」「終了」が 1 行ずつ増える
- launch タブに、launch が起動した 4 つのプロセスと launch ファイルが表示され、デバイスを追加すると `device_manager` の出力が流れ、プロセスとレベルで絞り込める
- パラメータタブで `threshold` を変えるとモーターが止まり、不正な値は拒否の理由が出る
- パラメータタブで安全制御の `enabled` を外すと、障害物があってもモーターが動く
- コンソールタブで `ros2 topic list` を実行すると、コンテナの中のトピックが表示される
- コンソールタブで `ros2 topic echo` の出力が流れ、「停止」でコンテナの中のコマンドも止まる
- コンソールタブで失敗したコマンドは、エラーの出力と終了コードが表示される
- ノード作成タブでひな形のノードを実行するとグラフに現れ、「停止」でグラフから消える
- ノード作成タブで「受けるだけ」のひな形を追加すると、距離センサーの値を受け取って表示する
- ノード作成タブで「受けて加工して送る」のひな形を動かし、LED をそのトピックにつなぐと、20 cm で点灯する
- ノード作成タブで 2 つのノードを同時に動かし、片方だけを止められる
- ノード作成タブで書いたノードは、ウィンドウを再読み込みしても残っている
- ノード作成タブのエディタは、コロンのあとの行を自動でインデントする
- ノード作成タブで失敗したノードは、トレースバックと終了コードが表示される
- パラメータタブでセンサーの `topic` と安全制御の `extra_sensor_topics` を書き換えると、結線が切れて、また繋がる

各テストの前に、ROS 2 側のデバイスを起動時の構成（センサー `front`、モーター `main`、安全制御）に戻し、画面を読み込み直します。テストのあとも同じ構成に戻ります。

GitHub Actions でも、Ubuntu のランナーで ROS 2 スタックを Docker で起動し、仮想ディスプレイ（`xvfb-run`）の上で同じテストを実行します。アプリは常に Colima のソケット（`~/.colima/default/docker.sock`）経由で Docker を呼ぶので、ランナーではその場所にランナーの Docker のソケットへのリンクを置いています（コンソールタブのテストが使います）。失敗したときは、スクリーンショットとトレースを成果物（`e2e-results`）として残します。ROS 2 スタックを起動した直後に実行するときは、`KAIROS_STACK_TIMEOUT_MS` にミリ秒を指定すると、スタックの準備ができるまで待ちます（例: `KAIROS_STACK_TIMEOUT_MS=120000 make e2e`）。

## ビルド

Apple Developer ID は不要です。アドホック署名で `KaiRos.app` を作ります。リポジトリのルートで実行します。

```bash
make app
```

`app/release/mac-arm64/KaiRos.app` ができます。アプリには ROS 2 の Docker 設定とノードのソースが含まれていて、初回の「起動」でイメージをビルドします。

配布用のディスクイメージ（DMG）を作るには、次を実行します。アプリをビルドしてから、署名済みの `KaiRos.app` をそのまま DMG に収めます。

```bash
make dmg
```

`app/release/KaiRos-<バージョン>-arm64.dmg` ができます。開いて `KaiRos.app` を「アプリケーション」フォルダにドラッグすると、インストールできます。

| コマンド | 内容 |
| :--- | :--- |
| `make dev` | 開発モードで起動する（`npm run dev`） |
| `make app` | アドホック署名の `KaiRos.app` を作る（`npm run build:mac`） |
| `make dmg` | `make app` のあと、DMG を作る（`npm run dist:dmg`） |
| `make e2e` | アプリをビルドして E2E テストを実行する（`npm run test:e2e`） |
| `make lint` | ESLint でアプリのコードを確かめる（`npm run lint`） |

`make` だけを実行すると、この一覧を表示します。

### アイコン

アプリのアイコンは `app/build/icon.svg` です。編集したら、`app/` で `npm run icon` を実行して `app/build/icon.png`（1024 × 1024）を作り直し、両方をコミットします。PNG への書き出しには Electron 自身を使うので、画像ツールを入れる必要はありません。electron-builder がこの PNG から `KaiRos.app` のアイコンを作ります。

### リリース

`v` で始まるタグ（例: `v0.3.0`）を push すると、GitHub Actions がテストを実行し、Apple シリコンの macOS ランナーで DMG を作って、そのタグの GitHub Release に添付します。

1. `app/package.json` の `version` を上げてコミットし、`main` に push します。
2. 同じバージョンのタグを付けて push します。

```bash
git tag v0.3.0
```

```bash
git push origin v0.3.0
```

- タグと `version` が違うと、DMG を作る前に止まります。
- `-rc.1` のように `-` の付いたバージョンは、プレリリースとして公開します。
- 公開前に、DMG の中の `KaiRos.app` がアドホック署名で正しく署名されていることと、KaiRos のアイコンが付いていること、ROS 2 の設定ファイルが入っていることを確かめます（`app/scripts/verify-dmg.sh`）。
- 必要なのはリポジトリ標準の `GITHUB_TOKEN` だけで、Apple Developer ID や追加のシークレットは使いません。

### 別の Mac で開くとき

アドホック署名のアプリをコピーしたり、DMG からインストールしたりして開くと、Gatekeeper にブロックされることがあります。その場合は次を実行してください（DMG からインストールしたときは `/Applications/KaiRos.app` を指定します）。

```bash
xattr -cr KaiRos.app
```

## ディレクトリ構成

```text
kairos/
├── app/                      # Electron アプリ
│   ├── build/                # アプリのアイコン（icon.svg と書き出した icon.png）
│   ├── e2e/                  # E2E テスト（Playwright）
│   ├── electron/             # Main プロセス（ContainerManager、コンソールのコマンド実行、自作ノードの実行、launch のログ読み、IPC、preload）
│   └── src/
│       ├── container/        # ヘッダー（コンテナの状態と起動・停止）
│       ├── emulator/         # Emulator ペイン
│       ├── missions/         # 学習ミッション（課題の定義と達成の判定、ミッションの欄）
│       ├── ros/              # roslibjs を包んだ通信層（RosClient）
│       ├── visualizer/       # Visualizer ペイン（グラフ、パケット、インスペクタ）
│       └── workbench/        # ワークベンチ（インスペクタ・トピック送信・サービス呼び出し・アクション・座標系・タイムライン・launch・パラメータ・ノード作成・コンソールのタブ）
├── docker/                   # ROS 2 コンテナの Dockerfile と compose ファイル
├── ros2_ws/src/
│   ├── kairos_nodes/         # ROS 2 ノード（Python）とテスト
│   └── kairos_interfaces/    # デバイス管理・グラフ取得のサービス定義と、サーボのアクション定義
├── docs/                     # 仕様書と README の画像
└── Makefile                  # make dev / make app / make dmg / make e2e
```

## トラブルシューティング

- **「Colima or Docker CLI was not found」と表示される**
  `colima` と `docker` が見つかっていません。`brew install colima docker docker-compose` でインストールしてください。別の場所に入れている場合は、ログインシェル（ターミナル）で `which docker` が通るか確認してください。
- **「起動」で Colima の起動に失敗する（`disk shrinking is not supported`）**
  Colima の設定に、既存の VM のディスクより小さいサイズが書かれています（`colima list` の表示も設定値なので、実際のサイズとは限りません）。
  1. 実際のディスクサイズを確認します: `ls -lh ~/.colima/_lima/colima/diffdisk`
  2. そのサイズ（GiB）を指定して起動します: `colima start --disk <サイズ>`
  3. それでも同じエラーになる場合は、インスタンス側の設定 `~/.colima/_lima/colima/colima.yaml` の `disk:` も同じ値にします（編集前にバックアップを取ってください）。
- **rosbridge が「未接続」のまま**
  ポート 9090 を別のプロセスが使っていないか確認してください（`lsof -i :9090`）。アプリは 2 秒ごとに自動で再接続します。

## ドキュメント

- [docs/SPEC.md](docs/SPEC.md): ROS 2 のノード・トピック・パラメータと GUI の仕様
- [docs/CONTAINER_MANAGER_SPEC.md](docs/CONTAINER_MANAGER_SPEC.md): Colima と ROS 2 コンテナを管理する ContainerManager の仕様
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): 開発の手順と注意（デバイスの種類やミッションを足すとき、rosbridge の注意、E2E で気になる現象を見かけたとき）
- [TASKS.md](TASKS.md): 残っている作業
- [CLAUDE.md](CLAUDE.md): 開発ルール（TDD、セキュリティ、コマンド一覧）
