[한국어](README.ko.md) · [English](README.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> このドキュメントは英語版の翻訳です。

# sb3 → Incredibox incredimod

**Sprunki 系 Scratch プロジェクト**（`.sb3`; Cocrea / Scratch）を PC 版 Incredibox の incredimod に変換します。変換結果はゲーム内の **IMPORTED** 一覧に表示されます。

> プロジェクトのアートとサウンドは制作者に帰属します。リミックスを許可している作品のみを変換し、設定に制作者クレジットを残し、作業フォルダはこのリポジトリの**外**に置いてください。

## プロジェクトの前提条件
- スプライト 1–20（Stage の直後）はアイコン順の 20 キャラクターです。
- `Icons` スプライトには `NN-a`（通常）および `NN-c`（使用中）のコスチュームがあります。
- キャラクターは `Loop 1` / `Loop 2` のメッセージ（broadcast）に反応します。グローバル変数 `phase` によって通常セットまたはホラーセットが選ばれます。
- `Preview` スプライトがカバーコスチュームを、Stage が背景（backdrop）を保持します。

## 必要環境
- Node.js 22 以上（グローバルの `fetch` および `WebSocket` を使用）
- Microsoft Edge または Google Chrome（SVG コスチュームをヘッドレスでレンダリング）
- PATH に `ffmpeg`（libvorbis 対応）

## 使い方
```powershell
# すべてを一度に実行：展開、config.js の下書き生成（ない場合）、全 phase のビルド、インストール
node convert.js "C:\Users\me\Downloads\project.sb3" --work H:\source\incredibox-work\my-mod --install
# config.js 編集後：再展開なしで再ビルド
node convert.js --work H:\source\incredibox-work\my-mod --install
```
`convert.js` は各 phase ごとにアートとオーディオを並列実行します（`--phase <n>` で特定 phase をビルド、`--config <file>` で別設定を使用）。個別ステップもそのまま動作します：
```powershell
node prepare.js "C:\Users\me\Downloads\project.sb3" --work H:\source\incredibox-work\my-mod
node build-art.js   --work H:\source\incredibox-work\my-mod --phase 1
node build-audio.js --work H:\source\incredibox-work\my-mod --phase 1
node build-pack.js  --work H:\source\incredibox-work\my-mod --phase 1 --install
```
`--install` を実行する前にゲームを終了してください。ゲームは `localmods.json` を書き換えるため、起動中にインストールすると失われてしまいます。そのため、`Incredibox*` の実行中は `--install` が拒否されます（`--force` で上書き可能）。毎回 `localmods.json.bak-<time>` のバックアップが書き出され、最新 5 件が保持されます。

`prepare.js` はプロジェクトから `config.js` の下書きを生成します（`autoconfig.js`）：テンポは保存されている `Delay` から、スロット間隔と高さは `Polo N` スプライトから、背景とカバーは現在のコスチュームから、スラッグはスプライト名から取得します。`TODO` が付いた行（原作者、出典、phase-2 テンポ）は確認が必要です。既存の `config.js` がある場合はそのまま維持されます。

| スクリプト | 用途 |
| --- | --- |
| `convert.js` | 全パイプラインを 1 コマンドで実行（prepare → art ∥ audio → pack、phase ごと）および処理時間表示 |
| `prepare.js` | sb3 を `<work>/src` に展開し、スプライト一覧を表示して `config.js` の下書きを作成（`autoconfig.js`） |
| `timeline.js` | ミニ Scratch インタプリタ：各キャラクターの Loop 1/2 スクリプトを実行し、コスチューム変更とサウンドを記録。`node timeline.js <project.json> [phase]` で要約を表示 |
| `build-art.js` | フレーム JSON 付きキャラクターシート、アイコンシート、背景、カバーを生成（`--measure-only` はサイズのみ出力） |
| `build-audio.js` | Scratch の重複再生を再現する正確な長さの A/B ループを生成 |
| `build-pack.js` | incredimod パック（`<versionId>.json`）をビルド。`--install` でインストールし `localmods.json` に登録 |
| `sb3-print.js` | スプライトのスクリプトを読みやすいテキストで出力：`node sb3-print.js <project.json> "<sprite>"` |

## config.js
[`configs/sprunke-kusoshi.js`](configs/sprunke-kusoshi.js) を参照してください。
- `phases`: `loopSec` は Scratch のディレイから算出されます（`floor(60/BPM*16*20)/20`）。`framesPerLoop` ≈ `loopSec × 24.2`。背景も指定します。
- `framing`:
  - `scratch` は元の構図を維持します（スロット幅 65 ステージ単位 → 164 px）。
  - `upper` は Incredibox 風に上半身を表示します。
  - `full` は全身を表示します。
- `panelCostume`: 空スロットスプライトのどのコスチュームを使うか指定します。`{}` はゲーム既定のビートボクサーを維持します。
- `characters[i]`: `slug`（ファイル名）、任意の `idle`（配置されているが無音のコスチューム；既定は `idle`、次に `0`、次に最初のコスチューム）、任意の `dy`（LD px、正の値でそのキャラクターを下へ移動 — 例：上端が見切れる背の高いフード）。`framing.fitTop: true` を設定すると、`dy` のないキャラクターはどのポーズもフレーム上端からはみ出さない最小限だけ下へ移動されます。
- `platform`: 原作が作られたプラットフォームで、クレジットに表示されます（既定は `Cocrea`）。

- `framing.slotUnits`（scratch モード）：`Polo N` スプライト間の x 距離（Interbox では 64）。これによりスケールはゲーム自身のレイアウト（スロット間隔 139.7 LD px、シート描画倍率 0.986）から算出され、キャラクターはスロット間隔に対して元のサイズを保ちます（64 の場合 k = 2.213）。従来の固定値 `k: 164 / 65`（Sprunke Kusoshi）はシート幅 1 枚分をスロット幅 1 つとして描くため約 16% 大きすぎました。
- `background: { mode: 'stage', slotY }`: 背景をステージ座標で描画し、キャラクターと位置を合わせます（`slotY` = ポロスロットの stage y）。これがないと背景画像がフレームを覆うように拡大縮小され、ステージより大きい背景は切り抜かれたり余白ができたりします。`modName`（+ phase ラベル）が `versionId` を決めるため、インストール済み MOD の名前は変更しないでください。

フォーマットの詳細はリポジトリの `AGENTS.md` の「PC Incredimod Format」を参照してください。
