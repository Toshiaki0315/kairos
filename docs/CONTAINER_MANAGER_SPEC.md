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
  2. 終了コードが非0（停止中）なら `colima list --json`（1 行に 1 プロファイルの JSON）で `default` の VM があるかを調べ、Colima を起動する。
     - まだなければ `colima start --vm-type vz --cpu 2 --memory 4` で作る。
     - すでにあれば `colima start` だけを実行する。大きさを渡すと、Colima はそれを VM の設定に書き込む（`--save-config` が既定）ので、利用者が決めた CPU とメモリが失われる。あるかどうか分からないときも、同じく大きさを渡さない。
     - 成功したら「このアプリが Colima を起動した」ことを記憶する。
  3. `docker compose -f <composePath> up -d --build` を実行（ROS 2 ノードはイメージに組み込むため、ソース更新を反映する。キャッシュが効くので通常は数秒）。
  4. 状態を `'running'` に更新。
- `stop(): Promise<void>`
  - `docker compose -f <composePath> down` を実行（Colima本体は他の作業に影響しないようデフォルトでは停止しない）。60 秒でタイムアウトする。
  - `-v` は付けない。走行の記録（名前付きボリューム `bags`）は残る。記録の途中なら、先に記録を閉じてから止める（[RECORDING_SPEC.md](RECORDING_SPEC.md)）。
- `didStartColima(): boolean`
  - 今回のアプリ起動中に `start()` が `colima start` を実行して成功していれば `true`。CLI や前回のセッションで起動済みだった Colima は対象外。`stopColima()` が成功すると `false` に戻る。
- `stopColima(): Promise<void>`
  - `colima stop` を実行する（120 秒でタイムアウト）。状態は `'stopping'` → `'idle'`、失敗時は `'error'`。
- `otherRunningContainers(): Promise<string[]>`
  - `docker ps --format {{.Names}}` から `docker compose -f <composePath> ps --format {{.Name}}` の名前を除いた、ROS 2 スタック以外の実行中コンテナ名を返す。コマンドが失敗した場合は空配列。

- `refresh(): Promise<ContainerState>`
  - `docker compose -f <composePath> ps --status running --quiet` の出力が空でなければ `'running'`、空またはコマンド失敗（Colima 停止中など）なら `'idle'` に更新する。起動・停止の処理中は状態を変えない。
  - アプリ起動時に呼び、CLI や前回のセッションで起動済みのスタックを検出する。

## 6. アプリ終了時の処理（`electron/quitFlow.ts`）
Cmd+Q などでアプリを終了するとき、`before-quit` で終了を保留して `shutdownBackend()` を実行し、完了後に終了する（`createQuitHandler()`。2 回目の `app.quit()` は `setImmediate` で次のターンに回す。`before-quit` の発火中に呼ぶと、ウインドウだけが閉じてアプリが残るため）。
1. `didStartColima()` が `true` の場合だけ、確認ダイアログ「Colima も終了しますか？」を出す。`otherRunningContainers()` が空でなければ、一緒に停止するコンテナ名をダイアログに表示する。
2. `stop()` で ROS 2 スタックを停止する（ダイアログの回答にかかわらず常に実行）。
3. ダイアログで「Colima も終了する」を選んだ場合だけ `stopColima()` を実行する。「Colima は終了しない」を選んだ場合、Colima は動かしたままにする。
- `stop()` や `stopColima()` が失敗しても、アプリの終了は続行する。
- 環境変数 `KAIROS_KEEP_BACKEND_ON_QUIT=1` を指定すると、何も停止せずに終了する（ROS 2 スタックを共有する E2E テスト用）。
- `make dev` で開発サーバーが Electron を再起動するときも、何も停止しない（`electron/devRestart.ts`）。vite-plugin-electron は SIGTERM で再起動し、アプリからは普通の終了と見分けがつかない。そこで `vite.config.ts` の `onstart` が、先に IPC で `kairos:dev-restart` を送る。アプリはコンテナの中で実行中のコマンドを止めてから `kairos:dev-restart-ready` を返し、開発サーバーはそれを待って（最長 5 秒）再起動する。パッケージ版では、この合図を受け付けない。

## 7. TDD テストケース（Vitest で最初に Red を作る項目）
1. **環境変数付与の検証**: コマンド実行時、`env.PATH` に `/opt/homebrew/bin` が含まれ、`env.DOCKER_HOST` が Colima のソケットパスになっていること。
2. **未インストール検知**: `which colima` が失敗した場合、状態が `'error'` になり、Homebrew でのインストール案内を含むエラーを投げること。
3. **Colima 停止時の自動起動**: `colima status` が失敗した場合、`colima start` が呼ばれ、その後 `docker compose up -d --build` が呼ばれること。大きさ（`--vm-type vz --cpu 2 --memory 4`）は、`default` の VM がまだないときだけ渡すこと。VM があるとき、一覧を読めないときは渡さないこと。
4. **Colima 起動済み時のスキップ**: `colima status` が成功した場合、`colima start` を呼ばずに直接 `docker compose up -d --build` が呼ばれること。
5. **終了処理**: `stop()` を呼ぶと `docker compose down` が実行され、状態が `'idle'` に戻ること。
6. **Colima 起動の記憶**: `colima start` を実行して成功したときだけ `didStartColima()` が `true` になること。起動済みだった場合や `colima start` が失敗した場合は `false` のままであること。
7. **Colima の停止**: `stopColima()` を呼ぶと `colima stop` が実行され、状態が `'idle'` に戻り、`didStartColima()` が `false` に戻ること。
8. **ほかのコンテナの検出**: `otherRunningContainers()` が ROS 2 スタック以外の実行中コンテナ名だけを返し、Docker に接続できないときは空配列を返すこと。
9. **終了フロー**: アプリが Colima を起動していなければ確認せずに ROS 2 スタックだけを停止すること。起動していれば確認し、回答に応じて Colima を停止する／しないこと。停止に失敗しても例外を投げないこと。
