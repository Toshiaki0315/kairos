# ROS 2 のアップグレード（Jazzy → Lyrical）

ROS 2 を Jazzy Jalisco から Lyrical Luth に上げるときの手順と注意点です。
2026-12-14 に調べ、Lyrical 上で実際にビルドとテストを試した結果をもとにしています。
**アップグレードはまだ行っていません。** 調査で見つかった非互換だけを、Jazzy のまま先に直してあります（[#115](https://github.com/Toshiaki0315/kairos/pull/115)）。着手するときは、版数や挙動が変わっていないかを確かめ直してください。

## 1. 結論

- 移行先は **Lyrical Luth**（LTS、2031 年 5 月まで）。Kilted Kaiju は非 LTS で、2026 年末にサポートが切れるため対象外。
- Jazzy のサポートは 2029 年 5 月まであるので、急ぐ必要はない。
- 試した範囲で見つかった非互換（製品コード 2 か所とテスト用ヘルパー 1 か所）は、Jazzy のまま直してある。いまのソースは、Jazzy でも Lyrical でも ROS 2 のテストがすべて通る（#115）。
- いちばんのリスクは rosbridge のメジャーバージョンが 2 つ上がること。E2E テストで確かめるまで、移行できるとは言い切れない。

## 2. ディストリビューションの状況

| ディストリビューション | 種別 | リリース | サポート期限 |
| :--- | :--- | :--- | :--- |
| Jazzy Jalisco（現在） | LTS | 2024 年 5 月 | 2029 年 5 月 |
| Kilted Kaiju | 非 LTS | 2025 年 5 月 | 2026 年 11〜12 月（資料により異なる） |
| Lyrical Luth | LTS | 2026 年 5 月 22 日 | 2031 年 5 月 |

Lyrical の Tier 1 プラットフォームは Ubuntu 26.04（amd64・arm64）だけです。

## 3. 何が変わるか

Lyrical の公式イメージ `ros:lyrical-ros-base`（arm64）に、このリポジトリの `docker/Dockerfile` と同じパッケージを入れて確かめた版数です。

| 項目 | Jazzy（現在） | Lyrical |
| :--- | :--- | :--- |
| ベース OS | Ubuntu 24.04 | Ubuntu 26.04 |
| Python | 3.12 | 3.14 |
| rclpy | 7.1.13 | 10.0.11 |
| rosbridge_server・rosapi | 2.7.1 | 4.2.1 |
| rosbag2・ros2bag | （未確認） | 0.33.4 |

`ros-lyrical-rosbridge-server` と `ros-lyrical-ament-flake8` は apt で入ります。

## 4. 試した結果

| 試したこと | 結果 |
| :--- | :--- |
| `colcon build`（`kairos_interfaces`・`kairos_nodes`） | 成功 |
| `pytest /ros2_ws/src`（flake8 を含む） | 修正前は 439 件中 9 件失敗。修正後は 439 件すべて成功（Jazzy でも同じ） |
| `ros2 launch kairos_nodes kairos.launch.py`（修正前のソースで実施） | 7 つのノードが起動、エラーなし |
| サーボを追加して `ros2 action send_goal`（修正前のソースで実施） | `SUCCEEDED` で終了 |

### 失敗していた 9 件（修正済み）

次の 2 点は Jazzy でも動くので、アップグレードを待たずに直しました（#115）。表は修正前の状態と、行った修正です。

| 件数 | テスト | 原因 | 直し方 |
| :--- | :--- | :--- | :--- |
| 2 | `test_mount.py`・`test_nodes.py` の各 1 件 | rclpy のロガーから `warn()` がなくなり、`AttributeError` になっていた | `mount.py` と `safety_controller.py` の `get_logger().warn(...)` を `warning(...)` に変えた |
| 7 | `test_servo_action.py` | テスト用の `spin_until`（`test/ros_helpers.py`）が、呼ぶたびに新しい executor を作っていた。Lyrical の rclpy では、前の executor で始まったアクションの処理が次の executor に引き継がれず、結果が返らない | ヘルパーが、1 つのテストの間は同じ executor を使い回すようにした。回すのは、これまでどおり渡されたノードだけ |

7 件のほうは、ヘルパーを直しただけで Lyrical でも通ったので、テスト側の問題でした。`servo.py` のアクションサーバーは変えていません。

新しくコードを書くときは、ロガーは `warning()` を使い、テストでは `spin_until` を通して回してください。テストの途中で executor を作り直すと、Lyrical で同じ失敗になります（`test_device_manager.py` のように、1 つの executor をテストの最後まで使うのは問題ありません）。

## 5. 手順

Strict TDD（`CLAUDE.md`）に従い、先に失敗を確かめてから直します。

1. **Jazzy のまま先に直せるものを直す。** 4 章の 2 点は済んでいる。着手するときに 9 章の方法で Lyrical のテストを流し、その後に増えた非互換があれば、同じように先に直す。
2. **ディストリビューション名を変える。** `jazzy` を `lyrical` に変える箇所：
   - `docker/Dockerfile`（`FROM`。ダイジェストも `docker pull ros:lyrical-ros-base` が表示するものに変える。apt のパッケージ名 2 つ、`setup.sh` のパス）
   - `docker/ros_entrypoint.sh`（`setup.bash` のパス）
3. **ROS 2 のテストを通す。**
   `docker compose -f docker/docker-compose.yml run --rm --build ros2 pytest /ros2_ws/src`
   2026-12-14 の時点では、手順 2 だけですべて通る見込み（9 章の方法で 439 件成功）。失敗があれば、その後に増えた非互換なので、ここで直す。
4. **Jazzy 向けの回避策を見直す。** 6 章の一覧を 1 つずつ確かめる。
5. **アプリのテストと E2E を通す。** `cd app && npm test`、`make lint`、`make e2e`。CI の `e2e` ジョブは Ubuntu のランナーで同じイメージをビルドするので、そこでも確かめられる。
6. **実機で動かす。** `make dev` でアプリを起動し、7 章の項目を手で確かめる。
7. **文書を更新する。** `CLAUDE.md`、`AGENTS.md`、`README.md`（構成図）、`docs/SPEC.md`、`ros2_ws/src/kairos_nodes/flake8.ini` の冒頭のコメント、この文書。
8. **リリースする。** `app/package.json` の版数を上げ、タグ `v<version>` を push する。

## 6. Jazzy 向けの回避策

Jazzy の不具合や制約に合わせて書いたコードです。Lyrical で不要になっていれば外せますが、外す前に必ず確かめてください。

| 場所 | 内容 | 確かめ方 |
| :--- | :--- | :--- |
| `device_manager.py` の `DEVICE_PARAMETERS` | Jazzy の rclpy は、ノードを消しても `~/get_type_description` サービスをグラフから外さない。そのためデバイスを `start_type_description_service: false` で作っている（`docs/SPEC.md` §4.1） | 回避策を外し、同じ名前のデバイスを何度も追加・削除して、サービスが残らないかを `ros2 service list` で見る。`test_device_manager.py` に、この挙動を前提にしたテストがある |
| `graph_inspector.py` | Jazzy の rosapi では足りない情報を、1 回の呼び出しでまとめて返している | rosapi 4.2.1 で同じ情報が取れるかを見る。取れても、消えたノードを 1 回で反映できる利点は残る |
| `RoslibRosClient.ts` の `subscribeLatched` | roslib の `Topic` が QoS を指定できないので、rosbridge の `subscribe` を直接送っている | roslib 側の話なので、ROS 2 を上げても変わらない見込み。rosbridge 4 系で `qos` の書式が同じかだけ確かめる |

## 7. 注意点と未確認の項目

試していないもの、試した範囲では分からなかったものです。

- **rosbridge 2.7 → 4.2 と roslibjs（`roslib` 2.1.0）の組み合わせ。** プロトコルの互換性は試していない。アクション（`send_action_goal`・`cancel_action_goal`）と、`qos` 付きの `subscribe` は、このアプリが rosbridge に直接送っているので特に注意する。
- **rosbridge の起動。** `kairos_nodes/rosbridge.py` が `rosbridge_server` の実行ファイル（`lib/rosbridge_server/rosbridge_websocket`）を同じプロセスで動かし、`RosbridgeWebSocket.check_origin` を差し替えている（アプリ以外の Web ページを断るため）。4 系でも、そのファイルの場所、`rosbridge_server` から `RosbridgeWebSocket` を import できること、パラメータ `unregister_timeout` の名前が同じかを確かめる。この形にしてからは Lyrical で試していない。
- **`ros2 bag`。** 録画と再生のコマンド（`app/electron/bag/Bags.ts`）が使う引数、`--all-topics`・`--exclude-regex`・`--exclude-topics`・`--custom-data`・`--disable-keyboard-controls`・`--start-paused`・`--clock`・`--remap` が 0.33 系で同じかを確かめる。録画の開始を知るために、出力の `Subscribed to topic '...'` という文面にも頼っている。`metadata.yaml` の形（`rosbag2_bagfile_information` 以下）も読んでいる。
- **Jazzy で録った録画。** `/bags` のボリュームに残っている録画が、Lyrical の `ros2 bag play` で再生できるかは分からない。
- **Python 3.14。** アプリのノード編集で配っているテンプレート（`app/src/workbench/nodeTemplates.ts`）と、ミッションの手本のコードが動くかを確かめる。利用者が自分で保存したノードのファイルにも影響する。
- **コンソールのラッパー。** `ContainerConsole` は、コンテナの `setsid`・`bash`・`kill`・`timeout` に頼っている。Ubuntu 26.04 のイメージに入っているかを確かめる（起動とアクションは通ったが、アプリ経由では試していない）。
- **flake8。** `ament_flake8` の設定（`flake8.ini`）は Jazzy のものをもとにしている。Lyrical でも通ったが、既定の設定が変わっていれば合わせる。
- **イメージの大きさとビルド時間。** 比べていない。
- **戻し方。** 問題が出たら `jazzy` に戻して `docker compose ... up -d --build` をやり直せばよい。録画のボリュームは消えないが、Lyrical で録ったものが Jazzy で読めるかは分からない。

## 8. あわせて見直せること

`TASKS.md` の「QoS の選択」は rosbridge の対応待ちとしていますが、Jazzy の rosbridge 2.7.1 にも、送信側（`advertise`・`publish`）で `qos` を受け取るコードがすでに入っていました。実際に効くかは試していません。アップグレードとは別に見直せる可能性があります。

## 9. 試し方（リポジトリを変えずに）

調査では、次の Dockerfile をリポジトリの外に置き、リポジトリのルートをビルドコンテキストにして使いました。動いているスタックのイメージ（`kairos-ros2`）には触れません。

```dockerfile
FROM ros:lyrical-ros-base
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ros-lyrical-rosbridge-server ros-lyrical-ament-flake8 \
    python3-pytest python3-colcon-common-extensions \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /ros2_ws
COPY ros2_ws/src ./src
RUN . /opt/ros/lyrical/setup.sh && colcon build
RUN printf '#!/bin/bash\nset -e\nsource /opt/ros/lyrical/setup.bash\nsource /ros2_ws/install/setup.bash\nexec "$@"\n' > /kairos_entrypoint.sh \
    && chmod +x /kairos_entrypoint.sh
ENTRYPOINT ["/kairos_entrypoint.sh"]
CMD ["ros2", "launch", "kairos_nodes", "kairos.launch.py"]
```

```bash
docker build -f <この Dockerfile> -t kairos-ros2-lyrical-probe .
docker run --rm kairos-ros2-lyrical-probe pytest /ros2_ws/src -q -p no:cacheprovider
docker rmi kairos-ros2-lyrical-probe
```

2026-12-14 の `main`（#115 のマージ後）では、`439 passed` になります。これより少なければ、その後のコードか Lyrical 側の更新で非互換が増えています。

## 10. 参考

- [ROS 2 Lyrical Luth Released!](https://discourse.openrobotics.org/t/ros-2-lyrical-luth-released/55021)
- [Release Lyrical Luth](https://docs.ros.org/en/lyrical/Releases/Release-Lyrical-Luth.html)
- [Lyrical Luth Supported Platforms](https://docs.ros.org/en/lyrical/Releases/lyrical/supported-platforms.html)
- [ROS 2 Release Schedule](https://docs.ros.org/en/lyrical/The-ROS2-Project/Release-Schedule.html)
- [rosbridge_suite](https://github.com/robotwebtools/rosbridge_suite)
