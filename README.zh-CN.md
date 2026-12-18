[한국어](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> 本文是韩文 README 的翻译。（`AGENTS.md` 为韩文。）

# Incredibox ModLoader

**适用于 Incredibox PC（Steam）版的模组加载器。**
它可以注入 JS/CSS 模组，扩展引擎让 PC 版也能运行 **100 角色 / 10 Polo** 模组，并让安卓用的模组 APK 直接在 PC 上运行。

> ⚠️ 本仓库不包含任何游戏文件。需要在 Steam 购买的正版 Incredibox。
> 这是非官方的同人项目，与 So Far So Good（Incredibox 开发商）无关。

## 主要功能

| 功能 | 说明 |
| --- | --- |
| 🧩 JS/CSS 模组 | 只需创建 `Mods/<模组>/mod.json` 即可向渲染进程注入脚本和样式，也支持主进程脚本 |
| 💯 100 角色 / 10 Polo（PC 版） | 解除图标 20 个、Polo 7 人的限制，PC 模组包最多支持 100 个角色（20 × 5 行）和 10 个 Polo。附带将多个模组合并为一个的混搭（mashup）构建器 |
| 📱 运行安卓模组 APK | 解包 APK 的 Web 资源并在 PC 上运行 — 自动将 100 角色的图标排成 20×5 网格，可调整画面缩放 |
| 🎛️ F10 覆盖层 | 显示已安装模组的列表、状态和错误，启动 APK 模组（Play）/ 返回 PC 版 |
| 🛠️ 开发工具 | 按 `F12` 或 `Ctrl+Shift+I` 打开 DevTools，日志位于 `Mods/modloader.log`（上一次运行的日志为 `modloader.prev.log`） |
| ⚡ 快速启动 | 为避免每次都对 204MB 的自解压包进行解压，只在 `Modded\` 文件夹中解压一次 |

## 环境要求

- Windows 11 + **Incredibox（Steam，已在 v1.2.9 上确认）**
- 只使用安装程序 exe 时，不需要其他程序。
  - Windows 10 自带的 `tar.exe` 可能无法解压 7z，请预先安装 [7-Zip](https://7-zip.org) 或 [Bandizip](https://www.bandisoft.com/bandizip/)（安装程序会自动找到并使用）。
- 使用脚本安装或使用 APK 工具时：[Node.js](https://nodejs.org/) 18 及以上 + [Bandizip](https://www.bandisoft.com/bandizip/)（`bz.exe`）
- 使用混搭构建器或 Scratch 转换器时：另需 [ffmpeg](https://ffmpeg.org/)（PATH），混搭构建器还需要 Python 3 + Pillow（`pip install pillow`）

## 安装（安装程序 exe — 推荐）

1. 下载并运行 `IncrediboxModLoader-Setup.exe`。（自行构建：`powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` → `build\IncrediboxModLoader-Setup.exe`）
2. 确认游戏文件夹已被自动识别。如果找不到，请通过 **浏览...** 选择 `Incredibox_steam.exe` 所在的文件夹。
3. 点击 **安装 / 更新**（约 10 秒）。完成后在 Steam 中 ▶ 开始游戏即可。

- **卸载（恢复原版）**：将 Steam 可执行文件恢复为原版。`Modded\`（模组和 APK 存档数据）会保留。
- Steam 更新游戏或校验文件完整性时，启动器会被原版覆盖，请重新运行安装程序。
- 命令行：`IncrediboxModLoader-Setup.exe --install [--game-dir <文件夹>] [--target <文件夹>] [--no-launcher]`、`--uninstall`、`--status`

## 安装（脚本 — 开发用）

```powershell
git clone https://github.com/magjangin/incredibox-mod-loader.git
cd incredibox-mod-loader
powershell -ExecutionPolicy Bypass -File scripts\setup-game.ps1
```

- 会从 Steam 库中 **自动查找** Incredibox 的安装路径，并从 Program Files/PATH 中查找 Bandizip。
- 如果找不到，请手动指定：`-GameDir "<安装路径>"`、`-Bandizip "<bz.exe 路径>"`、`-TargetDir "<解压位置>"`（默认值 `<GameDir>\Modded`）

安装完成后，**直接在 Steam 中 ▶ 开始游戏** 即可。
安装过程会把 `Incredibox_steam.exe` 替换为一个小型启动器（原版保存为 `Incredibox_steam.original.exe`），由启动器运行 `Modded\Incredibox.exe`。
如果左下角显示 `ModLoader v0.3.1 (… JS, … APK) [F10]` 徽章，说明游戏是通过模组加载器启动的。

| 情况 | 方法 |
| --- | --- |
| 仅此一次以原版（vanilla）游戏启动 | 按住 **Shift** 在 Steam 中开始游戏 |
| 不使用启动器安装 | `setup-game.ps1 -NoLauncher`（此时直接运行 `Modded\Incredibox.exe`） |
| 恢复原状 | `setup-game.ps1 -Uninstall`（恢复原版 exe，保留 `Modded\`） |
| Steam 更新游戏 / 校验完整性之后 | 启动器已被原版覆盖，请重新运行 `setup-game.ps1` |

## 快捷键

| 键 | 操作 |
| --- | --- |
| `F10`（或点击徽章） | 打开/关闭模组覆盖层 |
| `F12` / `Ctrl+Shift+I` | DevTools |

## 制作模组

`<GameDir>\Modded\Mods\my-mod\mod.json`：

```json
{
  "id": "my-mod",
  "name": "My Mod",
  "version": "1.0.0",
  "author": "you",
  "description": "这个模组做什么",
  "renderer": "renderer.js",
  "css": "style.css",
  "main": "main.js",
  "enabled": true
}
```

| 字段 | 运行位置 | 说明 |
| --- | --- | --- |
| `renderer` | 游戏页面 | 接收 `ModLoader`（API）和 `mod`（元数据）两个参数的脚本主体 |
| `css` | 游戏页面 | 以 `<style>` 标签注入 |
| `main` | Electron 主进程 | 通过 `require` 加载。如果导出一个函数，会传入 `{ app, BrowserWindow, ipcMain, logger, mod, loaderVersion }` |
| `enabled` | — | 为 `false` 时跳过。文件夹名以 `.`/`_` 开头时也会跳过 |

```js
// renderer.js
ModLoader.log(mod.id, '안녕하세요!');
```

渲染进程 API（`window.IncrediboxModLoader`）：`version`、`mods`、`apkMods`、`isApkMode`、`log(modId, ...args)`、`launchApkMod(id)`、`backToPc()`、`toggleOverlay()`

示例：[`mods-example/hello-mod`](mods-example/hello-mod)

## 安卓模组 APK

将 APK 连同其中的 Web 引擎一起解包，按与原安卓版完全相同的方式运行。

```powershell
node scripts\unpack-apk-mod.js "C:\path\to\mod.apk"
```

会解包到 `Modded\ApkMods\<模组名>\`，在游戏中通过 `F10` → **Play**（或 IMPORTED 列表中同一模组的 ▶）启动。用覆盖层的 `-`/`+` 调整画面缩放，用 **Back to PC Incredibox**（或关闭窗口）返回。安卓引擎没有 PC 版的模组列表和制作人员按钮，因此从 0.3.1 起，加载器会在 APK 主界面左上角加入一个外观相同的 **←（返回 PC）** 按钮。

- APK 模组在 **独立窗口 + 独立存储** 中运行。存档数据（混音、语言设置）不会与 PC 版混在一起。
- 在 APK 模组中制作的混音会自动备份到 `ApkMods\<模组>\saves\`（`backup-latest.json`，以及连已删除的内容也全部保留的 `backup-archive.json`）。
- 要从备份恢复，请在 `ApkMods\<模组>\restore\` 中放入 `{"key": "mix-…", "value": "<备份中的值>"}` 格式的 JSON，然后运行该模组。

> 参考：此脚本会把录音时长限制（`recmaxloop`）提高到 999 个循环，并禁用安卓专用的 `cordova.js`。

要导入到 PC 版的模组列表，请使用 `node scripts\import-apk.js "<mod.apk>"`（注册到 `%APPDATA%\Incredibox\incredimods\`，需在关闭游戏的状态下运行）。如果已有同名模组用 `unpack-apk-mod.js` 解包过，点击 ▶ 时会在 APK 窗口中打开。

## Scratch（Sprunki）作品 → Incredibox 模组

将 Cocrea/Scratch 上的 Sprunki 系作品（`.sb3`）转换为 PC 版 Incredibox 模组。角色动画通过模拟原作脚本来重现；声音方面，将原作中叠加播放的声音按原样混合，制作成长度精确的 A/B 循环。以与原作相同的构图绘制，结果会登记到 **IMPORTED** 列表中。

```powershell
node scripts\sb3-to-incredimod\convert.js "<作品.sb3>" --work "<仓库外的工作文件夹>" --install
```

如果没有 `config.js`，会分析作品并自动生成（节奏、槽位间隔、背景、封面、角色名）。原作者、出处等标记为 `TODO` 的行请确认。游戏运行时会拒绝安装（因为游戏会覆盖 `localmods.json`）。

> 只转换允许改编（remix）的作品，并保留原作者署名。不要把原作文件和转换结果上传到仓库。详细内容：[scripts/sb3-to-incredimod/README.zh-CN.md](scripts/sb3-to-incredimod/README.zh-CN.md)

## 100 角色 / 10 Polo 混搭（PC 版）

从模组加载器 0.3.0 起，会在首次运行时对 PC 版引擎（`script.min.js`）打一次补丁（原文件保存为 `script.min.js.orig`），解除图标 20 个 / Polo 7 人的限制。如果模组包的 `app.json` 中角色多于 20 个，图标会按每行 20 个排成多行，并出现 `nbpolo` 值所指定数量的 Polo。普通模组和基础版本保持不变（只有录音时长限制提高到约 9999 秒）。

要把多个 20 角色模组（已安装的 PC 模组、安卓 APK、打包的 Electron 构建、已解包的 `asset-v*` 文件夹）合并为一个，请使用混搭构建器。即使 BPM 不同，也会在保持音高的同时对齐节奏，并重新对齐动画帧。

1. 将 [`scripts/build-100p-mod.example.json`](scripts/build-100p-mod.example.json) 复制到仓库外的工作文件夹，修改名称、`workDir` 和源路径。
2. 关闭游戏后运行。

```powershell
node scripts\build-100p-mod.js "<工作文件夹>\config.json" --install
```

- 每个源的角色必须正好是 20 个。5 个源即为 100 个角色。
- 超过 40 个角色时，默认使用 LD（低分辨率）精灵图，将内存和包体积减少到四分之一（可通过 `spriteQuality` 更改）。
- 中间文件（`<workDir>\tmp`）在构建结束后删除。要保留请使用 `--keep-tmp`。
- 详细设置项和注意事项：[AGENTS.md](AGENTS.md) §3.0.4

> 合并他人制作的模组时，请保留原作者署名（`crew`、`modders`），并在发布成果之前征得原作者的许可。

## 工作原理

```
Incredibox_steam.exe (NSIS) ─▶ app-64.7z ─▶ Modded\Incredibox.exe + resources\app.asar
                                                         │ extract-asar.js
                                                         ▼
                                   resources\app\package.json  "main": "modloader/main.js"
                                                         │
modloader/main.js ── 扫描 Mods/·ApkMods/、日志、DevTools 快捷键、修正 Steam 启动参数
        │           dom-ready 时注入 renderer.js + 模组代码
        │           engine-patch.js：对 script.min.js 打一次补丁（100 角色 / 10 Polo）
        └─▶ require('../src/elec-index.js')   （启动原本的游戏）
```

详细的设计意图和注意事项请参阅 [AGENTS.md](AGENTS.md)。

## 项目结构

```
launcher/         放在 Steam 可执行文件位置的启动器（C#，安装时用 .NET Framework 的 csc 构建）
installer/        单文件 exe 安装程序（C#，用 scripts/build-installer.ps1 构建）
modloader/        主进程引导（main.js）、引擎补丁（engine-patch.js）、渲染进程 API 与覆盖层（renderer.js）
scripts/          setup-game.ps1, build-installer.ps1, extract-asar.js, unpack-apk-mod.js, import-apk.js,
                  build-100p-mod.js(+ example.json), lib/common.js
scripts/sb3-to-incredimod/   Scratch（.sb3）→ Incredibox 模组转换器
mods-example/     示例模组
```

## 故障排除

- **徽章不显示** → 说明是以原版启动的。请确认没有按住 Shift，以及启动器没有因 Steam 更新而被覆盖，然后重新运行 `setup-game.ps1`。日志位于 `Modded\Mods\modloader.log`
- **找不到 Incredibox/Bandizip** → 指定 `-GameDir`、`-Bandizip` 参数，或环境变量 `INCREDIBOX_DIR`、`BANDIZIP`
- **游戏更新后无法运行** → 重新运行安装程序（或 `setup-game.ps1`）（会重新解压 Modded 文件夹并重新安装加载器）
- **100 角色模组的图标只显示 20 个** → 请查看 `Modded\Mods\modloader.log` 中的 `[EnginePatch]` 行。如果是 `Skipping`，说明游戏更新导致补丁位置发生了变化，因此以默认引擎运行。
- **安装脚本停在 "Incredibox is running"** → 请关闭游戏后重新运行（游戏运行时会覆盖 `localmods.json`，导致安装丢失）。确有必要时可使用 `--force`。
