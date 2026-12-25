# 開発メモ

KaiRos を開発するときの手順と注意です。仕様は [SPEC.md](SPEC.md)、開発ルールとコマンドは [CLAUDE.md](../CLAUDE.md)、残っている作業は [TASKS.md](../TASKS.md) を参照してください。

## デバイスの種類を足すとき

#57〜#65 で同じ手順を踏んでいます。

- ROS 側: ノードを `kairos_nodes/` に書き、`devices.py` の `KINDS`、`device_manager.py` の `DEVICE_FACTORIES` と `_on_list`、`ListDevices.srv`・`AddDevice.srv`、`setup.py` に登録する。`device_manager.py` の import はアルファベット順にする（flake8 の I100）。タイマーは `self.create_timer` ではなく `steady.py` の `create_steady_timer` で作る（`test_clock_set_back.py` が全種類を確かめる）。
- アプリ側: `src/ros/devices.ts`（種類・名前空間・`DeviceNames`・組み合わせのファイルが使う `DEVICE_NAME_KEYS`・トピック）、`rosGraph.ts` の `nodeKind` の正規表現、`AddDeviceForm.tsx` の `KIND_GROUPS`、`EmulatorPane.tsx` のカードとグループの説明に足す。入力を持つ種類は、グラフで線を引けるように `src/visualizer/connection.ts` の `RECEIVER_TYPES` にも足す。
- E2E: `e2e/rosbridge.ts`（`DeviceList` とリセットの一覧）と `e2e/fixtures.ts`（カードのロケーターと `addDevice` の種類）に足す。

## サンプル

- サンプル（`src/emulator/samples.ts`）は、組み合わせのファイルと同じ形でデバイスとパラメータを書いている。デバイスのパラメータ名・既定のトピック・値の範囲を変えたら、サンプルも見直す。
- `samples.test.ts` は、ファイルとして読めることと結線先だけを確かめる。実際に読み込めるか（パラメータが拒まれないか）は、E2E の `setup-file.spec.ts` が確かめる。
- メインプロセスもメニューのためにこのファイルを読むので、ここでは型だけを import する。

## ミッションを足すとき

- 判定は実際の ROS の状態で行う。launch とタイムラインのタブは判定できないので、課題にしていない。
- 判定に使えるのは、グラフ、各トピックの最新のメッセージと最初に受け取ったメッセージ、パラメータの値（`watchedParameters`、1 秒ごとに読む）、`/tf_static` の座標系、「サービス呼び出し」タブで返事が届いた呼び出し（`serviceCalls`）、「走行環境」タブで終わった繰り返し試験（`tests`）。サービスの呼び出しは ROS のグラフに現れないので、ほかから呼んだ分は判定できない。
- アクションの状態のように、あとから購読しても過去の分がまとめて届くトピックでは、最初に受け取ったメッセージの時点ですでに終わっていたものを数えない。

## rosbridge と画面側の注意

- 送り手が一度しか送らないトピック（`/tf_static` など）は、`subscribe(..., { latched: true })` で購読する。rosbridge は、指定がないと購読を始めた時点の送り手に合わせて QoS を決めるので、あとから現れた送り手の一度きりのメッセージを取りこぼす。
- rosbridge は `float` の inf・NaN を JSON の `null` にして送る。範囲外を ±inf で送る `Range` や、測位できていない `NavSatFix` の位置は、アプリでは `null` として扱う。
- カードから送る publisher（`createPublisher`）は、state ではなく ref に持つ。effect の中で `setState` を呼ぶと、ESLint の React hooks のルールで止まる。
- `ContainerConsole.stop()` は、2 回目の呼び出しで強制終了する。閉じるのに時間がかかるもの（`ros2 bag`）を止めるときは `Bags.stop()` のように、終わるのを待つ間の呼び出しを 1 つにまとめる。再読み込みや終了と重なると、記録が読めなくなる。

## 手元で確かめるとき

- Playwright を `make e2e` を通さずに直接流すときは、先に `cd app && npm run build` でアプリをビルドし直す。古いビルドのまま流すと、足したばかりの画面がなくて失敗する。
- 手元でアプリを起動して確かめるときは、`KAIROS_KEEP_BACKEND_ON_QUIT=1` を付ける。付けないと、アプリの終了と一緒に ROS 2 のスタックが止まる（E2E のフィクスチャは付けている）。

## E2E で気になる現象を見かけたとき

- ノード作成の E2E「a node that fails shows its traceback and exit code」が、v0.7.0 のリリース PR の CI で一度だけ落ちた。エラーの最後の 1 行 `ValueError: boom` が出力になく、`[終了コード 1]` は出ていた（流し直すと通った）。出力は、コンテナの中で stderr を stdout にまとめて `docker compose exec -T` から受けている。また落ちたら、`docker compose exec` が最後の出力を取りこぼしていないかを疑う。
- 「グラフが一瞬古い状態に戻る」は、v0.4.0 の前に調べても再現しなかった。また見かけたら、タイムラインの E2E（追加・削除のあと 3 秒待って「起動」「終了」が 1 つずつ）が CI で捕まえるはずなので、その失敗のログから調べる。
- E2E を手元で同じスタックに続けて流すとき、所要時間（約 100 秒）や `/device_manager` のメモリ（約 82 MB）が回を追って増えるなら、ROS グラフに残り続けるものがないかを疑う（#39 では、消したデバイスの `~/get_type_description` サービスが残っていた）。

## リリース

- 手順は README の「リリース」を参照。`app/package.json` の版を上げる PR をマージしてから、注釈付きのタグ（「KaiRos X.Y.Z」）を push する。
- ワークフローが作るリリースノートは、インストールの説明と PR 題名の一覧だけなので、日本語の要約をリリースのあとで先頭に足している（v0.4.0〜v0.12.0 で実施）。
