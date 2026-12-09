# KaiRos ContainerManager Specification (Electron Main Process)

## 1. 責務
Electron の Main プロセス上で Colima と ROS 2 コンテナのライフサイクルを管理し、状態変化を Renderer（GUI）へ通知する。

## 2. 依存性の注入（テスト容易性）
外部コマンド実行は `CommandRunner` インターフェースに抽象化する。
```ts
export interface CommandResult {
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  timeoutMs?: number; // 超過したらコマンドを強制終了して reject する
}

export interface CommandRunner {
  run(command: string, args: string[], env: NodeJS.ProcessEnv, options?: RunOptions): Promise<CommandResult>;
}
```

## 3. 環境変数ルール（macOS GUIアプリ対策）
すべてのコマンド実行時、以下の環境変数を必ず付与する。
- `PATH`: `/opt/homebrew/bin:/usr/local/bin:<ログインシェルの PATH>:${process.env.PATH ?? ''}`（重複は先に出たものを残して除く）
  - ログインシェルの PATH は、最初のコマンド実行前に一度だけ `<shell> -ilc 'printf "<開始マーカー>%s<終了マーカー>" "$PATH"'` で取得する。シェルは `$SHELL` → `os.userInfo().shell` → `/bin/zsh` の順に選ぶ。
  - 起動メッセージ等が混ざってもマーカー間だけを取り出す。失敗・5 秒のタイムアウト・出力なしの場合は省略して続行する。
  - 目的: Finder や Dock から起動したアプリは launchd の最小限の PATH（`/usr/bin:/bin:/usr/sbin:/sbin`）しか持たないため、Rancher Desktop や OrbStack など Homebrew 以外の場所にある docker も見つけられるようにする。
- `DOCKER_HOST`: `unix://${os.homedir()}/.colima/default/docker.sock`

## 4. 状態遷移（State）
`'idle' | 'checking' | 'starting_colima' | 'starting_ros2' | 'running' | 'stopping' | 'error'`

## 5. メソッド仕様
- `ensureColimaInstalled(): Promise<boolean>`
  - `which colima` と `which docker` を実行して存在確認する。
- `start(): Promise<void>`
  1. `colima status` を実行。
  2. 終了コードが非0（停止中）なら `colima start --vm-type vz --cpu 2 --memory 4` を実行。
  3. `docker compose -f <composePath> up -d --build` を実行（ROS 2 ノードはイメージに組み込むため、ソース更新を反映する。キャッシュが効くので通常は数秒）。
  4. 状態を `'running'` に更新。
- `stop(): Promise<void>`
  - `docker compose -f <composePath> down` を実行（Colima本体は他の作業に影響しないようデフォルトでは停止しない）。

- `refresh(): Promise<ContainerState>`
  - `docker compose -f <composePath> ps --status running --quiet` の出力が空でなければ `'running'`、空またはコマンド失敗（Colima 停止中など）なら `'idle'` に更新する。起動・停止の処理中は状態を変えない。
  - アプリ起動時に呼び、CLI や前回のセッションで起動済みのスタックを検出する。

## 6. TDD テストケース（Vitest で最初に Red を作る項目）
1. **環境変数付与の検証**: コマンド実行時、`env.PATH` に `/opt/homebrew/bin` が含まれ、`env.DOCKER_HOST` が Colima のソケットパスになっていること。
2. **未インストール検知**: `which colima` が失敗した場合、状態が `'error'` になり、Homebrew でのインストール案内を含むエラーを投げること。
3. **Colima 停止時の自動起動**: `colima status` が失敗した場合、`colima start --vm-type vz --cpu 2 --memory 4` が呼ばれ、その後 `docker compose up -d --build` が呼ばれること。
4. **Colima 起動済み時のスキップ**: `colima status` が成功した場合、`colima start` を呼ばずに直接 `docker compose up -d --build` が呼ばれること。
5. **終了処理**: `stop()` を呼ぶと `docker compose down` が実行され、状態が `'idle'` に戻ること。
