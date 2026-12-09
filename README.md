# KaiRos

macOS 上で ROS 2 の Pub/Sub 通信と仮想ハードウェア（IoT センサー・モーター）の連携を、目で見ながら学べるデスクトップアプリです。
ROS 2 は Colima 上の Docker コンテナで動き、アプリは rosbridge 経由でつながります。

## できること

- **ヘッダー**: ボタン1つで Colima と ROS 2 コンテナを起動・停止できます。コンテナと rosbridge の接続状態を表示します。
- **Emulator（左ペイン）**
  - 距離センサーのスライダー（0〜100 cm）
  - 安全制御ノードの有効/無効トグル
  - `linear.x` に合わせて回るモーター
- **Visualizer（右ペイン）**
  - ノードとトピックの関係を React Flow のグラフで表示します。
  - メッセージが届くたびに、エッジの上をパケットが流れます。
  - エッジかトピックをクリックすると、最新のメッセージの中身と受信レート（Hz）をインスペクタに表示します。

## 仕組み

```mermaid
flowchart LR
  subgraph App["KaiRos.app (Electron)"]
    UI["Renderer (React)<br/>Emulator / Visualizer"]
    Main["Main プロセス<br/>ContainerManager"]
  end
  subgraph VM["Colima VM"]
    Docker["Docker Engine"]
    subgraph C["ROS 2 Jazzy コンテナ（Docker Engine 上で動作）"]
      RB["rosbridge<br/>:9090"]
      S["/virtual_distance_sensor"]
      SC["/safety_controller"]
      M["/virtual_motor"]
    end
  end
  UI -- "WebSocket (roslibjs)" --> RB
  Main -- "colima start<br/>docker compose up / down" --> Docker
  S -- "/sensor/distance" --> SC
  SC -- "/cmd_vel" --> M
```

| ノード | 役割 | 動き |
| :--- | :--- | :--- |
| `/virtual_distance_sensor` | Publisher | パラメータ `distance` の値を `/sensor/distance` に 10 Hz で送る |
| `/safety_controller` | Sub / Pub | 距離が 20 cm 以下なら `/cmd_vel` の `linear.x = 0.0`、それ以外は `0.5` を送る |
| `/virtual_motor` | Subscriber | `/cmd_vel` を受け取り、速度が変わるとログに出す |

GUI のスライダーやトグルは、各ノードの ROS 2 パラメータを `set_parameters` サービスで書き換えます。詳しくは [docs/SPEC.md](docs/SPEC.md) を参照してください。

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

開発モード（Vite の開発サーバーと Electron が起動し、コードを変更すると反映されます）:

```bash
cd app
npm run dev
```

ビルドしたアプリを使う場合は、[ビルド](#ビルド) で作った `app/release/mac-arm64/KaiRos.app` を開きます。

### 操作の流れ

1. ヘッダーの「起動」を押します。Colima が止まっていれば自動で起動し、そのあと ROS 2 コンテナを起動します。
   - 初回はイメージのビルドに数分かかります。2回目以降は数秒です。
   - ROS 2 が動いていてもヘッダーの rosbridge 表示が「接続済み」になるまでは、Emulator を操作できません。
2. 距離スライダーを 20 cm 以下にすると、モーターが止まります。
3. 安全制御のトグルを外すと、障害物があってもモーターは回り続けます。
4. Visualizer のエッジかトピックをクリックすると、流れているメッセージと受信レートを確認できます。
5. 「停止」を押すと ROS 2 コンテナを止めます。他の作業に影響しないよう、Colima 自体は止めません。

### ROS 2 バックエンドだけを使う

アプリを使わずに、コマンドで ROS 2 を起動・停止することもできます。以下はリポジトリのルートで実行します。

```bash
# 起動（rosbridge: ws://localhost:9090）
docker compose -f docker/docker-compose.yml up -d --build

# 停止
docker compose -f docker/docker-compose.yml down
```

## テスト

開発は TDD で進めています（テストを先に書き、失敗を確認してから実装します）。

```bash
# アプリのユニットテスト・コンポーネントテスト（Vitest）
cd app
npm test

# 変更を監視して自動で再実行
npm run test:watch
```

```bash
# ROS 2 ノードのテスト（pytest）。リポジトリのルートで、Colima を起動した状態で実行
docker compose -f docker/docker-compose.yml run --rm --build ros2 pytest /ros2_ws/src
```

GitHub Actions でも、`main` への push と pull request のたびに両方のテストが実行されます。

## ビルド

Apple Developer ID は不要です。アドホック署名で `KaiRos.app` を作ります。

```bash
cd app
npm run build:mac
```

`app/release/mac-arm64/KaiRos.app` ができます。アプリには ROS 2 の Docker 設定とノードのソースが含まれていて、初回の「起動」でイメージをビルドします。

### 別の Mac で開くとき

アドホック署名のアプリをコピーして開くと、Gatekeeper にブロックされることがあります。その場合は次を実行してください。

```bash
xattr -cr KaiRos.app
```

## ディレクトリ構成

```text
kairos/
├── app/                      # Electron アプリ
│   ├── electron/             # Main プロセス（ContainerManager、IPC、preload）
│   └── src/
│       ├── container/        # ヘッダー（コンテナの状態と起動・停止）
│       ├── emulator/         # Emulator ペイン
│       ├── ros/              # roslibjs を包んだ通信層（RosClient）
│       └── visualizer/       # Visualizer ペイン（グラフ、パケット、インスペクタ）
├── docker/                   # ROS 2 コンテナの Dockerfile と compose ファイル
├── ros2_ws/src/kairos_nodes/ # ROS 2 ノード（Python）とテスト
└── docs/                     # 仕様書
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
- [CLAUDE.md](CLAUDE.md): 開発ルール（TDD、セキュリティ、コマンド一覧）
