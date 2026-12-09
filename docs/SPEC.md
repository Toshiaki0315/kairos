# KaiRos System Specification

## 1. ROS 2 Topic & Node Definitions
センサーとモーターは実行中に追加・削除できる。`<name>` は各デバイスの名前（例: `front`, `left`）。

| Node Name | Role | Topic | Message Type | Payload Example |
| :--- | :--- | :--- | :--- | :--- |
| `/sensors/<name>` | Publisher | `/sensors/<name>/distance` | `std_msgs/msg/Float32` | `{"data": 25.0}` |
| `/safety_controller` | Sub / Pub | Sub: 全 `/sensors/*/distance`<br>Pub: 全 `/motors/*/cmd_vel` | `Float32` -> `Twist` | 最も近いセンサーの距離 <= 20.0 で `linear.x = 0.0`、それ以外は `0.5`。センサーが 0 台のときは停止 |
| `/motors/<name>` | Subscriber | `/motors/<name>/cmd_vel` | `geometry_msgs/msg/Twist` | `{"linear": {"x": 0.5, "y": 0, "z": 0}}` |
| `/device_manager` | Service | — | `kairos_interfaces/srv/*` | センサー・モーターの起動と停止（1.2 参照） |
| `/graph_inspector` | Service | — | `kairos_interfaces/srv/GetGraph` | GUI が描くグラフを 1 回の呼び出しで返す（1.3 参照） |

- 安全制御はファンイン（複数センサー → 1 ノード）とファンアウト（1 ノード → モーターごとの別トピック）を担う。
- 安全制御は 0.5 秒ごとに ROS グラフを調べてデバイスを見つける。センサーは `/sensors/<name>/distance` に Publisher があるあいだ、モーターはノード `/motors/<name>` が `/motors/<name>/cmd_vel` を購読しているあいだ有効とみなす（rosbridge や `ros2 topic echo` の購読はモーターとみなさない）。指令は 10 Hz で全モーターに送る。

### 1.1 Parameters (GUI からの操作手段)
GUI は rosbridge 経由で各ノードの `set_parameters` サービス（`rcl_interfaces/srv/SetParameters`）を呼び出してノードを操作する。

| Node | Parameter | Type | Default | 説明 |
| :--- | :--- | :--- | :--- | :--- |
| `/sensors/<name>` | `distance` | double | `50.0` | 距離センサーの値 (cm)。範囲 0.0〜100.0 外の値は拒否される。10 Hz で `/sensors/<name>/distance` に publish |
| `/safety_controller` | `enabled` | bool | `true` | `false` のとき安全停止を無効化し、距離に関係なく `cruise_speed` を送る |
| `/safety_controller` | `threshold` | double | `20.0` | この距離 (cm) 以下で停止する |
| `/safety_controller` | `cruise_speed` | double | `0.5` | 障害物がないときの `linear.x` |
| `/device_manager` | `initial_sensors` | string[] | `["front"]` | 起動時に作るセンサー |
| `/device_manager` | `initial_motors` | string[] | `["main"]` | 起動時に作るモーター |

### 1.2 Device Manager Services
`/device_manager` はセンサー・モーターのノードを自分のプロセス内で動かし（rclpy にはコンポーネントコンテナがないため、同じ executor に `add_node` / `remove_node` する）、次のサービスで追加・削除する。型は `ros2_ws/src/kairos_interfaces` で定義する。

| Service | Type | Request | Response |
| :--- | :--- | :--- | :--- |
| `/device_manager/add_device` | `kairos_interfaces/srv/AddDevice` | `kind` (`sensor` / `motor`), `name` | `success`, `message` |
| `/device_manager/remove_device` | `kairos_interfaces/srv/RemoveDevice` | `kind`, `name` | `success`, `message` |
| `/device_manager/list_devices` | `kairos_interfaces/srv/ListDevices` | — | `sensors[]`, `motors[]` |

- 名前は英小文字・数字・`_` の 1〜16 文字で、英小文字から始める。同じ種類で同じ名前は使えない。種類ごとに最大 8 台。
- 失敗時は `success = false` と理由を `message` に返す。

### 1.3 Graph Inspector
`/graph_inspector/get_graph`（`kairos_interfaces/srv/GetGraph`）は、全ノードとその Publish / Subscribe トピック、全トピックの型を 1 回で返す。rosapi の `/rosapi/node_details` は削除直後のノードを問い合わせるとクラッシュする（Jazzy）ため、GUI はこちらを使う。収集中に消えたノードは結果から外す。

- パッケージ: `ros2_ws/src/kairos_nodes`（`ament_python`）、`ros2_ws/src/kairos_interfaces`（`ament_cmake`、サービス・メッセージ定義）
- 起動: `ros2 launch kairos_nodes kairos.launch.py`（rosbridge_websocket :9090、rosapi、`/safety_controller`、`/device_manager`、`/graph_inspector`）
- `/motors/<name>` は最新の `linear.x` を保持しログ出力する。GUI のモーターアニメーションは `/motors/<name>/cmd_vel` を直接購読して描画する。

## 2. GUI Layout
- **Header**: Colima / ROS 2 の接続ステータス表示、起動・停止コントロール
- **Left Pane (Emulator)**:
  - センサー・モーターの追加フォーム（種類と名前）
  - センサーごとのスライダー（0cm 〜 100cm）と削除ボタン
  - 安全制御ノードの有効/無効トグル
  - モーターごとの回転アニメーション（`linear.x` に比例して回転速度が変化）と削除ボタン
- **Right Pane (Visualizer)**:
  - React Flow によるノード・トピックグラフ（実際の ROS グラフから描画し、デバイスの増減に追従する）
  - メッセージ受信時にエッジ上をパケットが流れるアニメーション
  - エッジクリックで最新ペイロードと受信レート（Hz）を表示するインスペクタ

### 2.1 GUI 実装メモ
- 通信層: `RosClient` インターフェース（`app/src/ros/types.ts`）で roslibjs（v2）を抽象化し、テストでは `FakeRosClient` を注入する。rosbridge (`ws://localhost:9090`) が切れた場合は 2 秒ごとに再接続する。
- Header: Colima/ROS 2 コンテナ状態（起動時に `ContainerManager.refresh()` で検出）と rosbridge 接続状態を別々に表示する。
- ROS グラフ: 接続中は `useRosGraph` が 1 秒ごとに `/graph_inspector/get_graph` を呼ぶ。rosbridge・rosapi・`/device_manager`・`/graph_inspector`・名前が `_` で始まるノードと、`/rosout`・`/parameter_events` は表示しない。グラフが変わらないあいだは同じオブジェクトを返し、再描画や再購読を起こさない。デバイスの追加・削除の直後にも取り直す。
- Emulator: センサー・モーターの一覧は ROS グラフのノード名（`/sensors/<name>`, `/motors/<name>`）から作る。スライダーは `/sensors/<name>` の `distance`、トグルは `/safety_controller` の `enabled` を `set_parameters` で更新する。ドラッグ中は送信中の要求が終わるまで最新値だけを保持して送る。接続時に `get_parameters` で現在値を読み込む。追加・削除は `/device_manager` のサービスを呼び、失敗理由を表示する。
- Visualizer: ノードとトピックを別ノードとして、最長経路の深さで列を決めて左→右に配置する（Publisher → Topic → Subscriber）。同じ列のノードは名前順に縦に並べ、中央揃えにする。グラフに含まれる全トピックを購読し、増減に合わせて購読を足し引きする。メッセージ 1 件ごとに、そのトピックの全エッジ上を 800ms かけてパケットが移動する。エッジまたはトピックノードのクリックでインスペクタに表示し、受信レートは直近 2 秒間の受信間隔から算出する。

## 3. Packaging (macOS 27)
- ROS 2 ノードは Docker イメージに組み込む（ビルドコンテキストはリポジトリルート、パッケージ版では `Resources/`）。そのため `docker/`・`ros2_ws/src/`・`.dockerignore` を `extraResources` に同梱する。Colima のマウント設定に依存しないよう、bind mount は使わない。
- `electron-builder` を使用し、`productName: "KaiRos"`, `appId: "com.local.kairos"`, `mac.identity: null`, `mac.hardenedRuntime: false` を設定してアドホック署名で `KaiRos.app` を生成する。
