# KaiRos System Specification

## 1. ROS 2 Topic & Node Definitions
| Node Name | Role | Topic | Message Type | Payload Example |
| :--- | :--- | :--- | :--- | :--- |
| `/virtual_distance_sensor` | Publisher | `/sensor/distance` | `std_msgs/msg/Float32` | `{"data": 25.0}` |
| `/safety_controller` | Sub / Pub | Sub: `/sensor/distance`<br>Pub: `/cmd_vel` | `Float32` -> `Twist` | 距離 <= 20.0 で `linear.x = 0.0`、それ以外は `0.5` |
| `/virtual_motor` | Subscriber | `/cmd_vel` | `geometry_msgs/msg/Twist` | `{"linear": {"x": 0.5, "y": 0, "z": 0}}` |

### 1.1 Parameters (GUI からの操作手段)
GUI は rosbridge 経由で各ノードの `set_parameters` サービス（`rcl_interfaces/srv/SetParameters`）を呼び出してノードを操作する。

| Node | Parameter | Type | Default | 説明 |
| :--- | :--- | :--- | :--- | :--- |
| `/virtual_distance_sensor` | `distance` | double | `50.0` | 距離センサーの値 (cm)。範囲 0.0〜100.0 外の値は拒否される。10 Hz で `/sensor/distance` に publish |
| `/safety_controller` | `enabled` | bool | `true` | `false` のとき安全停止を無効化し、距離に関係なく `cruise_speed` を送る |
| `/safety_controller` | `threshold` | double | `20.0` | この距離 (cm) 以下で停止する |
| `/safety_controller` | `cruise_speed` | double | `0.5` | 障害物がないときの `linear.x` |

- パッケージ: `ros2_ws/src/kairos_nodes`（`ament_python`）
- 起動: `ros2 launch kairos_nodes kairos.launch.py`（rosbridge_websocket :9090 と rosapi を含む）
- `/virtual_motor` は `/cmd_vel` の最新 `linear.x` を保持しログ出力する。GUI のモーターアニメーションは `/cmd_vel` を直接購読して描画する。

## 2. GUI Layout
- **Header**: Colima / ROS 2 の接続ステータス表示、起動・停止コントロール
- **Left Pane (Emulator)**:
  - 距離センサーのスライダー（0cm 〜 100cm）
  - 安全制御ノードの有効/無効トグル
  - モーターの回転アニメーション（`linear.x` に比例して回転速度が変化）
- **Right Pane (Visualizer)**:
  - React Flow によるノード・トピックグラフ
  - メッセージ受信時にエッジ上をパケットが流れるアニメーション
  - エッジクリックで最新ペイロードと受信レート（Hz）を表示するインスペクタ

### 2.1 GUI 実装メモ
- 通信層: `RosClient` インターフェース（`app/src/ros/types.ts`）で roslibjs（v2）を抽象化し、テストでは `FakeRosClient` を注入する。rosbridge (`ws://localhost:9090`) が切れた場合は 2 秒ごとに再接続する。
- Header: Colima/ROS 2 コンテナ状態（起動時に `ContainerManager.refresh()` で検出）と rosbridge 接続状態を別々に表示する。
- Emulator: スライダーは `/virtual_distance_sensor` の `distance`、トグルは `/safety_controller` の `enabled` を `set_parameters` で更新する。ドラッグ中は送信中の要求が終わるまで最新値だけを保持して送る。接続時に `get_parameters` で現在値を読み込む。
- Visualizer: ノードとトピックを別ノードとして左→右に配置する（Publisher → Topic → Subscriber）。メッセージ 1 件ごとに、そのトピックの全エッジ上を 800ms かけてパケットが移動する。エッジまたはトピックノードのクリックでインスペクタに表示し、受信レートは直近 2 秒間の受信間隔から算出する。

## 3. Packaging (macOS 27)
- ROS 2 ノードは Docker イメージに組み込む（ビルドコンテキストはリポジトリルート、パッケージ版では `Resources/`）。そのため `docker/`・`ros2_ws/src/`・`.dockerignore` を `extraResources` に同梱する。Colima のマウント設定に依存しないよう、bind mount は使わない。
- `electron-builder` を使用し、`productName: "KaiRos"`, `appId: "com.local.kairos"`, `mac.identity: null`, `mac.hardenedRuntime: false` を設定してアドホック署名で `KaiRos.app` を生成する。
