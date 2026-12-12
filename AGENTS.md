# Project: KaiRos

## Overview
macOS 27 上で Colima (ROS 2) と連携し、仮想IoTセンサー・モーターの Pub/Sub 通信を可視化する学習用デスクトップアプリ。
Repository: `git@github.com:Toshiaki0315/kairos.git`

## Tech Stack
- OS: macOS 27 (arm64)
- Container Runtime: Colima (`colima` + `docker` + `docker-compose`) ※Docker Desktop は使用しない
- Backend: ROS 2 Jazzy, `rosbridge_server`, Python 3
- Frontend / Desktop: Electron, React, TypeScript, Vite, React Flow (`@xyflow/react`), `roslibjs`
- Signing: macOS Ad-hoc signing (`identity: null` in electron-builder / `codesign --sign -`)
- VCS / CI: GitHub (`Toshiaki0315/kairos`) + GitHub Actions

## Development Process (Strict TDD)
すべての機能実装は以下の TDD サイクルを厳守すること。
1. **Red**: 実装コードを書く前に、必ず失敗するユニットテストを作成する。
2. **Green**: テストを通過する最小限の実装を行う。
3. **Refactor**: テストが通った状態を維持しつつリファクタリングする。

テストが1つでも失敗している状態で次のタスクに進んではならない。

## Container Runtime (Colima)
- Electron の Main プロセスに `ContainerManager` クラスを実装し、ライフサイクルを管理する（詳細は `docs/CONTAINER_MANAGER_SPEC.md` を参照）。
- **重要**: GUIアプリ実行時は `/opt/homebrew/bin` が `PATH` に含まれないため、コマンド実行時の `env.PATH` に必ず追加すること。
  - あわせてログインシェルの `PATH`（`$SHELL -ilc` で取得）も後ろに追加し、Homebrew 以外の場所にある docker にも対応する（`/opt/homebrew/bin` は常に先頭）。
- `DOCKER_HOST` は `unix://${HOME}/.colima/default/docker.sock` を明示指定すること。
- `child_process` の実行部分は `CommandRunner` インターフェースで抽象化し、Vitest でモックを使った TDD を行うこと。

## Commands
- Dev Mode: `make dev` (Vite + Electron; runs `npm ci` first when dependencies are missing or stale; npm's `predev` renames `node_modules`' `Electron.app` to KaiRos and re-signs it ad hoc, so the macOS menu bar says KaiRos; editing `app/electron/` restarts Electron but leaves the ROS 2 stack running, while quitting the app stops it)
- Frontend Unit Test: `cd app && npm test` (Vitest)
- Lint: `make lint` (= `cd app && npm run lint`; ESLint with React hook rules, zero warnings allowed; CI runs it)
- Frontend Build (Ad-hoc): `make app` (= `cd app && npm run build:mac`)
- Disk Image: `make dmg` (builds the app, then packages the signed `KaiRos.app` into `app/release/KaiRos-<version>-arm64.dmg`)
- Release: push a tag `v<version>` matching `app/package.json` → `.github/workflows/release.yml` runs the tests, `make dmg`, `app/scripts/verify-dmg.sh`, and attaches the DMG to a GitHub Release
- E2E Test: `make e2e` (builds the app, then runs Playwright against the real app; needs the ROS 2 stack running; set `KAIROS_STACK_TIMEOUT_MS` to wait for a stack that is still starting). CI runs it on Ubuntu with `xvfb-run`.
- ROS 2 Test: `docker compose -f docker/docker-compose.yml run --rm --build ros2 pytest /ros2_ws/src` (includes flake8 via `ament_flake8`, configured in `ros2_ws/src/kairos_nodes/flake8.ini`: max 99 chars per line, Google import order)
- Start ROS 2 Backend: `docker compose -f docker/docker-compose.yml up -d --build`

## Coding & Security Rules
- `roslibjs` との通信層はインターフェースで抽象化し、ユニットテスト時はモックを注入できるようにする。
- macOS のビルド設定では Apple Developer ID を要求せず、アドホック署名で `KaiRos.app` を生成すること。
- 外部ライブラリや他者のソースコードをリポジトリ内に直接コピー・配置せず、必ず `package.json` または `docker/Dockerfile` 経由で依存関係として管理すること。
- APIキー、パスワード、秘密鍵、個人のホームディレクトリ絶対パス（`/Users/...`）をソースコードやテストコードにハードコードしないこと。
