[한국어](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> この文書は韓国語 README の翻訳です。（`AGENTS.md` は韓国語で書かれています。）

# Incredibox ModLoader

**Incredibox PC（Steam）版用の MOD ローダー**です。
JS/CSS MOD を注入し、PC 版でも **100 キャラクター / 10 ポロ** の MOD を動かせるようにエンジンを拡張し、Android 用の MOD APK を PC でそのまま実行できるようにします。

> ⚠️ このリポジトリにはゲームファイルは含まれていません。Steam で購入した正規品の Incredibox が必要です。
> 非公式のファンプロジェクトであり、So Far So Good（Incredibox の制作会社）とは関係ありません。

## 主な機能

| 機能 | 説明 |
| --- | --- |
| 🧩 JS/CSS MOD | `Mods/<MOD>/mod.json` を作るだけでレンダラーにスクリプト・スタイルを注入。メインプロセスのスクリプトにも対応 |
| 💯 100 キャラクター / 10 ポロ（PC 版） | アイコン 20 個・ポロ 7 人の制限を解除し、PC の MOD パックで 100 キャラクター（20 × 5 段）・ポロ 10 人まで対応。複数の MOD を 1 つにまとめるマッシュアップビルダー付き |
| 📱 Android MOD APK の実行 | APK の Web アセットを展開して PC で実行 — 100 キャラクターのアイコンを 20×5 のグリッドに自動配置、画面倍率の調整 |
| 🎛️ F10 オーバーレイ | インストール済み MOD の一覧・状態・エラーを表示、APK MOD の起動（Play）/ PC 版への復帰 |
| 🛠️ 開発ツール | `F12` または `Ctrl+Shift+I` で DevTools、`Mods/modloader.log` のログ（前回の実行分は `modloader.prev.log`） |
| ⚡ 高速起動 | 204MB の自己解凍を毎回行わないよう、`Modded\` フォルダに一度だけ展開しておきます |

## 必要環境

- Windows 11 + **Incredibox（Steam、v1.2.9 で確認）**
- インストーラー exe だけを使う場合、ほかのプログラムは不要です。
  - Windows 10 では標準の `tar.exe` で 7z を展開できないことがあるので、[7-Zip](https://7-zip.org) または [Bandizip](https://www.bandisoft.com/bandizip/) をインストールしておいてください（インストーラーが自動で見つけて使います）。
- スクリプトでインストールする場合や APK ツールを使う場合: [Node.js](https://nodejs.org/) 18 以上 + [Bandizip](https://www.bandisoft.com/bandizip/)（`bz.exe`）
- マッシュアップビルダー・Scratch 変換ツールを使う場合: さらに [ffmpeg](https://ffmpeg.org/)（PATH）、マッシュアップビルダーには Python 3 + Pillow（`pip install pillow`）

## インストール（インストーラー exe — 推奨）

1. `IncrediboxModLoader-Setup.exe` をダウンロードして実行します。（自分でビルドする場合: `powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` → `build\IncrediboxModLoader-Setup.exe`）
2. ゲームフォルダが自動で検出されているか確認します。見つからない場合は **参照...** で `Incredibox_steam.exe` があるフォルダを選びます。
3. **インストール / アップデート** を押します（約 10 秒）。終わったら Steam から ▶ プレイするだけです。

- **アンインストール（元に戻す）**: Steam の実行ファイルを元に戻します。`Modded\`（MOD・APK のセーブデータ）は残します。
- Steam がゲームをアップデートしたり整合性チェックを行ったりするとランチャーが元のファイルで上書きされるので、インストーラーをもう一度実行してください。
- コマンドライン: `IncrediboxModLoader-Setup.exe --install [--game-dir <フォルダ>] [--target <フォルダ>] [--no-launcher]`、`--uninstall`、`--status`

## インストール（スクリプト — 開発用）

```powershell
git clone https://github.com/magjangin/incredibox-mod-loader.git
cd incredibox-mod-loader
powershell -ExecutionPolicy Bypass -File scripts\setup-game.ps1
```

- Steam ライブラリから Incredibox のインストールパスを、Program Files/PATH から Bandizip を **自動で探します。**
- 見つからない場合は直接指定してください: `-GameDir "<インストールパス>"`、`-Bandizip "<bz.exe のパス>"`、`-TargetDir "<展開先>"`（既定値 `<GameDir>\Modded`）

インストールが終わったら、**Steam からそのまま ▶ プレイ** するだけです。
セットアップが `Incredibox_steam.exe` を小さなランチャーに置き換え（元のファイルは `Incredibox_steam.original.exe` として保管）、ランチャーが `Modded\Incredibox.exe` を起動します。
左下に `ModLoader v0.3.1 (… JS, … APK) [F10]` のバッジが表示されていれば、MOD ローダー経由で起動しています。

| 状況 | 方法 |
| --- | --- |
| 元の（バニラの）ゲームを一度だけ起動する | **Shift** を押したまま Steam からプレイ |
| ランチャーなしでインストールする | `setup-game.ps1 -NoLauncher`（この場合は `Modded\Incredibox.exe` を直接実行） |
| 元に戻す | `setup-game.ps1 -Uninstall`（元の exe を復元、`Modded\` は残す） |
| Steam がゲームのアップデート / 整合性チェックをした後 | ランチャーが元のファイルで上書きされるので、`setup-game.ps1` をもう一度実行 |

## ショートカットキー

| キー | 動作 |
| --- | --- |
| `F10`（またはバッジをクリック） | MOD オーバーレイの開閉 |
| `F12` / `Ctrl+Shift+I` | DevTools |

## MOD の作り方

`<GameDir>\Modded\Mods\my-mod\mod.json`:

```json
{
  "id": "my-mod",
  "name": "My Mod",
  "version": "1.0.0",
  "author": "you",
  "description": "何をする MOD か",
  "renderer": "renderer.js",
  "css": "style.css",
  "main": "main.js",
  "enabled": true
}
```

| フィールド | 実行場所 | 説明 |
| --- | --- | --- |
| `renderer` | ゲームページ | `ModLoader`（API）、`mod`（メタデータ）の 2 つの引数を受け取るスクリプト本体 |
| `css` | ゲームページ | `<style>` タグとして注入 |
| `main` | Electron メインプロセス | `require` されます。関数を export すると `{ app, BrowserWindow, ipcMain, logger, mod, loaderVersion }` が渡されます |
| `enabled` | — | `false` ならスキップ。フォルダ名が `.`/`_` で始まる場合もスキップ |

```js
// renderer.js
ModLoader.log(mod.id, '안녕하세요!');
```

レンダラー API（`window.IncrediboxModLoader`）: `version`、`mods`、`apkMods`、`isApkMode`、`log(modId, ...args)`、`launchApkMod(id)`、`backToPc()`、`toggleOverlay()`

サンプル: [`mods-example/hello-mod`](mods-example/hello-mod)

## Android MOD APK

APK に含まれている Web エンジンごと展開し、元の Android 版とまったく同じように実行します。

```powershell
node scripts\unpack-apk-mod.js "C:\path\to\mod.apk"
```

`Modded\ApkMods\<MOD 名>\` に展開され、ゲーム内で `F10` → **Play**（または IMPORTED 一覧の同じ MOD の ▶）で起動します。オーバーレイの `-`/`+` で画面倍率を調整し、**Back to PC Incredibox**（またはウィンドウを閉じる）で戻ります。Android エンジンには PC 版の MOD 一覧・クレジットボタンがないため、0.3.1 からは APK のホーム画面左上に同じ見た目の **←（PC に戻る）** ボタンをローダーが追加します。

- APK MOD は **別ウィンドウ + 別ストレージ** で実行されます。PC 版とセーブデータ（ミックス、言語設定）が混ざることはありません。
- APK MOD で作ったミックスは `ApkMods\<MOD>\saves\` に自動でバックアップされます（`backup-latest.json`、削除したものまですべて残る `backup-archive.json`）。
- バックアップから復元するには、`ApkMods\<MOD>\restore\` に `{"key": "mix-…", "value": "<バックアップの値>"}` 形式の JSON を置いて、その MOD を起動してください。

> 参考: このスクリプトは録音の長さ制限（`recmaxloop`）を 999 ループに増やし、Android 専用の `cordova.js` を無効化します。

PC 版の MOD 一覧に取り込むには `node scripts\import-apk.js "<mod.apk>"` を使ってください（`%APPDATA%\Incredibox\incredimods\` に登録。ゲームを終了した状態で実行）。同じ名前で `unpack-apk-mod.js` によって展開済みの MOD があれば、▶ を押したときに APK ウィンドウで開きます。

## Scratch（Sprunki）作品 → Incredibox MOD

Cocrea/Scratch の Sprunki 系作品（`.sb3`）を PC 版 Incredibox の MOD に変換します。キャラクターのアニメーションは元作品のスクリプトをシミュレーションして再現し、サウンドは元作品のように重なって再生される音をそのままミックスして、正確な長さの A/B ループにします。元作品と同じ構図で描画し、結果は **IMPORTED** 一覧に登録されます。

```powershell
node scripts\sb3-to-incredimod\convert.js "<作品.sb3>" --work "<リポジトリ外の作業フォルダ>" --install
```

`config.js` がなければ作品を解析して自動で作成します（テンポ、スロット間隔、背景、カバー、キャラクター名）。原作者・出典など `TODO` と表示された行は確認してください。ゲームが起動している間はインストールを拒否します（ゲームが `localmods.json` を上書きするため）。

> リミックスを許可している作品だけを変換し、原作者のクレジットを残してください。元作品のファイルや変換結果はリポジトリに上げないでください。詳しくは: [scripts/sb3-to-incredimod/README.ja.md](scripts/sb3-to-incredimod/README.ja.md)

## 100 キャラクター / 10 ポロのマッシュアップ（PC 版）

MOD ローダー 0.3.0 からは、PC 版のエンジン（`script.min.js`）を初回起動時に一度だけパッチして（元のファイルは `script.min.js.orig` として保管）、アイコン 20 個 / ポロ 7 人の制限を解除します。MOD パックの `app.json` にキャラクターが 20 個より多くあると、アイコンが 20 個ずつ複数段に並び、`nbpolo` の値の数だけポロが登場します。通常の MOD と基本バージョンはそのままです（録音の長さ制限だけが約 9999 秒に増えます）。

20 キャラクターの MOD を複数（インストール済みの PC MOD、Android APK、パックされた Electron ビルド、展開済みの `asset-v*` フォルダ）1 つにまとめるには、マッシュアップビルダーを使います。BPM が異なっていても音程を保ったままテンポを合わせ、アニメーションのフレームも合わせ直します。

1. [`scripts/build-100p-mod.example.json`](scripts/build-100p-mod.example.json) をリポジトリ外の作業フォルダにコピーし、名前、`workDir`、ソースパスを書き換えます。
2. ゲームを終了してから実行します。

```powershell
node scripts\build-100p-mod.js "<作業フォルダ>\config.json" --install
```

- ソース 1 つあたりのキャラクターはちょうど 20 個でなければなりません。5 つで 100 キャラクターになります。
- 40 キャラクターを超えると、既定で LD（低解像度）スプライトを使い、メモリとパックのサイズを 4 分の 1 に減らします（`spriteQuality` で変更）。
- 中間ファイル（`<workDir>\tmp`）はビルドが終わると削除します。残すには `--keep-tmp`。
- 詳しい設定項目と注意事項: [AGENTS.md](AGENTS.md) §3.0.4

> ほかの人が作った MOD をまとめるときは、原作者のクレジット（`crew`、`modders`）を残し、成果物を配布する前に原作者の許可を得てください。

## 動作の仕組み

```
Incredibox_steam.exe (NSIS) ─▶ app-64.7z ─▶ Modded\Incredibox.exe + resources\app.asar
                                                         │ extract-asar.js
                                                         ▼
                                   resources\app\package.json  "main": "modloader/main.js"
                                                         │
modloader/main.js ── Mods/·ApkMods/ のスキャン、ログ、DevTools ショートカット、Steam 起動引数の補正
        │           dom-ready 時に renderer.js + MOD コードを注入
        │           engine-patch.js: script.min.js を 1 回だけパッチ（100 キャラクター / 10 ポロ）
        └─▶ require('../src/elec-index.js')   （元のゲームを起動）
```

詳しい設計意図と注意事項は [AGENTS.md](AGENTS.md) を参照してください。

## プロジェクト構成

```
launcher/         Steam の実行ファイルの位置に入るランチャー（C#、セットアップ時に .NET Framework の csc でビルド）
installer/        単一 exe のインストーラー（C#、scripts/build-installer.ps1 でビルド）
modloader/        メインプロセスのブートストラップ（main.js）、エンジンパッチ（engine-patch.js）、レンダラー API・オーバーレイ（renderer.js）
scripts/          setup-game.ps1, build-installer.ps1, extract-asar.js, unpack-apk-mod.js, import-apk.js,
                  build-100p-mod.js(+ example.json), lib/common.js
scripts/sb3-to-incredimod/   Scratch（.sb3）→ Incredibox MOD 変換ツール
mods-example/     サンプル MOD
```

## トラブルシューティング

- **バッジが表示されない** → 元のゲームとして起動しています。Shift を押したままにしていなかったか、Steam のアップデートでランチャーが上書きされていないかを確認し、`setup-game.ps1` をもう一度実行してください。ログは `Modded\Mods\modloader.log`
- **Incredibox/Bandizip が見つからない** → `-GameDir`、`-Bandizip` 引数、または環境変数 `INCREDIBOX_DIR`、`BANDIZIP` を指定
- **ゲームのアップデート後に動かない** → インストーラー（または `setup-game.ps1`）をもう一度実行（Modded フォルダを新しく展開し、ローダーを再インストール）
- **100 キャラクター MOD のアイコンが 20 個しか表示されない** → `Modded\Mods\modloader.log` の `[EnginePatch]` 行を確認してください。`Skipping` なら、ゲームのアップデートでパッチ位置が変わったため、標準のエンジンで実行されています。
- **インストールスクリプトが "Incredibox is running" で止まる** → ゲームを終了してからもう一度実行してください（ゲームが起動していると `localmods.json` が上書きされ、インストールが消えます）。どうしても必要な場合は `--force`。
