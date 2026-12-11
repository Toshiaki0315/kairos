# KaiRos 残作業

まだ手を付けていない作業の一覧です。仕様は [docs/SPEC.md](docs/SPEC.md) を参照してください。
着手するときは、ここから外して PR で実装し、`docs/SPEC.md` と `README.md` を更新します。

## 1. 保留している機能

いま残っているのは、どれも「必要になったらやる」か「上流の対応待ち」のものです。

| 機能 | 大きさ | メモ |
| :--- | :--- | :--- |
| ノード作成のノードを別コンテナで動かす | 低 | いまは ROS 2 のスタックと同じコンテナ・同じ権限で動く（SPEC.md §4.1「ノード作成」）。必要になったら、別コンテナにして CPU・メモリに上限を付ける |
| QoS の選択 | — | rosbridge 経由の送信では QoS を細かく指定できないため保留（SPEC.md §4.3）。rosbridge 側が対応したら見直す |

## 2. 上流の修正待ち

| 改善 | 大きさ | メモ |
| :--- | :--- | :--- |
| npm audit の残り | — | 指摘（moderate 11・high 1、2026-12-11）は、すべて electron-builder の中の依存（`tar`・`glob`・`minimatch` など）で、DMG を作るときにだけ使う開発用の依存。アプリに入る依存だけを見ると 0 件（`npm audit --omit=dev`）。electron-builder の更新が出たら `npm audit` を見直す |

## 3. 再開するときのメモ（2026-12-11 更新）

- 最新のリリースは **v0.7.0**（2026-12-11）。v0.6.0 のあとの変更（#67〜#70）が入っていて、中心は組み合わせの保存・読み込み（いま動いているデバイスとパラメータを JSON ファイルに保存し、読み込んで戻す、#68・#69）。ほかに日本語のメニュー、`make dev` でもメニューバーに KaiRos と出すこと（#69）、ヘッダーのアプリ名の削除（#68）。その前の v0.6.0 は、ROS 2 の標準のメッセージ型で送受信する新しいデバイス 8 種類（#57・#59〜#65）が中心。上の項目は、リリースの条件にしないと決めて残したもの。
- 次の版で何を出すかは、まだ決めていない。新しい作業を始めるときは、ここに足してから進める。
- まだ決めていないこと: 新しい 8 種類を安全制御につなぐか、ミッションにするか（安全制御は、いまも距離センサーと DC モーターだけを扱う）。8 種類がそろったら決めることにしていた。
- リリースの手順は README の「リリース」を参照。`app/package.json` の版を上げる PR をマージしてから、注釈付きのタグ（「KaiRos X.Y.Z」）を push する。ワークフローが作るリリースノートは、インストールの説明と PR 題名の一覧だけなので、日本語の要約はリリースのあとで先頭に足している（v0.4.0〜v0.7.0 で実施）。
- ミッションを足すとき: 判定は実際の ROS の状態で行う（launch とタイムラインのタブは判定できないので課題にしていない）。判定に使えるのは、グラフ・各トピックの最新のメッセージと最初に受け取ったメッセージ・パラメータの値（`watchedParameters`、1 秒ごとに読む）・`/tf_static` の座標系。アクションの状態のように、あとから購読しても過去の分がまとめて届くトピックでは、最初に受け取ったメッセージの時点ですでに終わっていたものを数えない。
- 送り手が一度しか送らないトピック（`/tf_static` など）は、`subscribe(..., { latched: true })` で購読する。rosbridge は、指定がないと購読を始めた時点の送り手に合わせて QoS を決めるので、あとから現れた送り手の一度きりのメッセージを取りこぼす。
- デバイスの種類を足すとき（#57〜#65 で同じ手順）:
  - ROS 側: ノードを `kairos_nodes/` に書き、`devices.py` の `KINDS`、`device_manager.py` の `DEVICE_FACTORIES` と `_on_list`、`ListDevices.srv`・`AddDevice.srv`、`setup.py` に登録する。`device_manager.py` の import はアルファベット順にする（flake8 の I100）。
  - アプリ側: `src/ros/devices.ts`（種類・名前空間・`DeviceNames`・組み合わせのファイルが使う `DEVICE_NAME_KEYS`・トピック）、`rosGraph.ts` の `nodeKind` の正規表現、`AddDeviceForm.tsx` の `KIND_GROUPS`、`EmulatorPane.tsx` のカードとグループの説明に足す。入力を持つ種類は、グラフで線を引けるように `src/visualizer/connection.ts` の `RECEIVER_TYPES` にも足す。
  - E2E: `e2e/rosbridge.ts`（`DeviceList` とリセットの一覧）と `e2e/fixtures.ts`（カードのロケーターと `addDevice` の種類）に足す。
- rosbridge は `float` の inf・NaN を JSON の `null` にして送る。範囲外を ±inf で送る `Range` や、測位できていない `NavSatFix` の位置は、アプリでは `null` として扱う。
- カードから送る publisher（`createPublisher`）は state ではなく ref に持つ。effect の中で `setState` を呼ぶと、ESLint の React hooks のルールで止まる。
- ノード作成の E2E「a node that fails shows its traceback and exit code」が、v0.7.0 のリリース PR の CI で一度だけ落ちた（エラーの最後の 1 行 `ValueError: boom` が出力になく、`[終了コード 1]` は出ていた。流し直すと通った。直近 40 回の CI では初めて）。出力は、コンテナの中で stderr を stdout にまとめて `docker compose exec -T` から受けている。また落ちたら、`docker compose exec` が最後の出力を取りこぼしていないかを疑う。
- 「グラフが一瞬古い状態に戻る」は、v0.4.0 の前に調べても再現しなかった。また見かけたら、タイムラインの E2E（追加・削除のあと 3 秒待って「起動」「終了」が 1 つずつ）が CI で捕まえるはずなので、その失敗のログから調べる。
- E2E を手元で同じスタックに続けて流すとき、所要時間（約 100 秒）や `/device_manager` のメモリ（約 82 MB）が回を追って増えるなら、ROS グラフに残り続けるものがないかを疑う（#39 では、消したデバイスの `~/get_type_description` サービスが残っていた）。
- Playwright を `make e2e` を通さずに直接流すときは、先に `cd app && npm run build` でアプリをビルドし直す（古いビルドのまま流すと、足したばかりの画面がなくて失敗する）。
- 手元でアプリを起動して確かめるときは、`KAIROS_KEEP_BACKEND_ON_QUIT=1` を付けないと、アプリの終了と一緒に ROS 2 のスタックが止まる（E2E のフィクスチャは付けている）。
