# KaiRos

macOS 上で ROS 2 の Pub/Sub 通信と仮想ハードウェア（IoTセンサー・モーター）の連携を視覚的に学べるデスクトップアプリです。

## 前提環境
- macOS 27 (Apple Silicon / arm64)
- Homebrew
- Node.js 22+
- Colima / Docker CLI

```bash
brew install colima docker docker-compose
```

## セットアップ
```bash
git clone git@github.com:Toshiaki0315/kairos.git
cd kairos/app
npm install
```

## テスト・ビルド
```bash
# フロントエンドのユニットテスト
cd app && npm test

# ROS 2 ノードのテスト（Colima 起動済みであること）
docker compose -f docker/docker-compose.yml run --rm --build ros2 pytest /ros2_ws/src

# ROS 2 バックエンドの起動（rosbridge: ws://localhost:9090）
docker compose -f docker/docker-compose.yml up -d --build

# macOS アプリ（アドホック署名）のビルド
cd app && npm run build:mac
```

### アドホック署名アプリの初回起動について
別マシンへ `KaiRos.app` をコピーして起動する際、macOS の Gatekeeper にブロックされる場合は以下を実行してください。

```bash
xattr -cr KaiRos.app
```
