# KaiRos 残作業

まだ終わっていない作業の一覧です。仕様は [docs/SPEC.md](docs/SPEC.md) を参照してください。
着手するときは、ここから外して PR で実装し、`docs/SPEC.md` と `README.md` を更新します。

| 作業 | 状態 | メモ |
| :--- | :--- | :--- |
| ノード作成のノードを別コンテナで動かす | 必要になったらやる | いまは ROS 2 のスタックと同じコンテナ・同じ権限で動く（SPEC.md §4.1「ノード作成」）。別コンテナにして、CPU・メモリに上限を付ける |
| QoS の選択 | rosbridge の対応待ち | rosbridge 経由の送信では QoS を細かく指定できない（SPEC.md §4.3）。rosbridge が対応したら見直す |
| ROS 2 を Lyrical に上げる | 必要になったらやる | Jazzy のサポートは 2029 年 5 月まで。手順と注意点は [docs/ROS2_UPGRADE.md](docs/ROS2_UPGRADE.md)（2026-12-14 に調査。ROS 2 のテストは Lyrical でも通る状態にしてある。E2E は未確認） |
| npm audit の残り | electron-builder の更新待ち | 指摘（moderate 11・high 1、2026-12-11）は、すべて electron-builder の中の依存（`tar`・`glob`・`minimatch`）で、DMG を作るときにだけ使う。アプリに入る依存は 0 件（`npm audit --omit=dev`）。electron-builder の更新が出たら見直す |
