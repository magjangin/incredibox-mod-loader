[한국어](README.ko.md) · [English](README.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> 本文档为英文原版的翻译。

# sb3 → Incredibox incredimod

将 **Sprunki 风格的 Scratch 作品**（`.sb3`；Cocrea / Scratch）转换为 PC 版 Incredibox 的 incredimod。转换结果会显示在游戏内的 **IMPORTED** 列表中。

> 作品的美术与声音归原作者所有。请仅转换原作者允许改编（remix）的作品，在配置中保留原作者署名，并将工作文件夹放在本仓库**之外**。

## 对作品的前置假设
- 角色精灵 1–20（紧跟在 Stage 之后）按图标顺序对应 20 个角色。
- `Icons` 精灵包含 `NN-a`（默认）和 `NN-c`（使用中）造型。
- 角色响应 `Loop 1` / `Loop 2` 广播。全局变量 `phase` 决定选择普通组还是恐怖组。
- `Preview` 精灵保存封面造型，Stage 保存背景（backdrop）。

## 环境要求
- Node.js 22 或更高版本（使用全局 `fetch` 和 `WebSocket`）
- Microsoft Edge 或 Google Chrome（无头渲染 SVG 造型）
- PATH 中包含带 libvorbis 的 `ffmpeg`

## 用法
```powershell
# 一步完成全部流程：解包、生成 config.js 草稿（若缺失）、构建所有 phase、安装
node convert.js "C:\Users\me\Downloads\project.sb3" --work H:\source\incredibox-work\my-mod --install
# 编辑 config.js 后：无需重新解包即可重新构建
node convert.js --work H:\source\incredibox-work\my-mod --install
```
`convert.js` 会为每个 phase 并行执行美术与音频构建（`--phase <n>` 构建单个 phase，`--config <file>` 使用其他配置）。单个步骤仍然可用：
```powershell
node prepare.js "C:\Users\me\Downloads\project.sb3" --work H:\source\incredibox-work\my-mod
node build-art.js   --work H:\source\incredibox-work\my-mod --phase 1
node build-audio.js --work H:\source\incredibox-work\my-mod --phase 1
node build-pack.js  --work H:\source\incredibox-work\my-mod --phase 1 --install
```
运行 `--install` 前请先关闭游戏。由于游戏会重写 `localmods.json`，在游戏运行时安装的内容会丢失。因此当 `Incredibox*` 正在运行时会拒绝 `--install`（可用 `--force` 强制覆盖）。每次都会写入 `localmods.json.bak-<time>` 备份，并保留最新的 5 份。

`prepare.js` 会根据作品起草 `config.js`（`autoconfig.js`）：节拍来自保存的 `Delay`，槽位间距与高度来自 `Polo N` 精灵，背景和封面来自当前造型，slug 来自精灵名称。标注为 `TODO` 的行（作者、出处、phase-2 节拍）需要人工核对。若已存在 `config.js` 则会保留。

| 脚本 | 用途 |
| --- | --- |
| `convert.js` | 用一条命令执行完整流水线（prepare → art ∥ audio → pack，按 phase）并输出耗时 |
| `prepare.js` | 将 sb3 解包到 `<work>/src`，列出精灵并起草 `config.js`（`autoconfig.js`） |
| `timeline.js` | 迷你 Scratch 解释器：运行每个角色的 Loop 1/2 脚本并记录造型切换与声音。`node timeline.js <project.json> [phase]` 打印摘要 |
| `build-art.js` | 生成带帧 JSON 的角色图集、图标图集、背景与封面（`--measure-only` 仅打印尺寸） |
| `build-audio.js` | 生成精确长度的 A/B 循环，重现 Scratch 的叠加播放效果 |
| `build-pack.js` | 构建 incredimod 包（`<versionId>.json`）。`--install` 进行安装并登记到 `localmods.json` |
| `sb3-print.js` | 将精灵脚本打印为可读文本：`node sb3-print.js <project.json> "<sprite>"` |

## config.js
参见 [`configs/sprunke-kusoshi.js`](configs/sprunke-kusoshi.js)。
- `phases`：`loopSec` 来自 Scratch 延迟（`floor(60/BPM*16*20)/20`）。`framesPerLoop` ≈ `loopSec × 24.2`。同时设置背景。
- `framing`：
  - `scratch` 保留原版构图（槽位宽度 65 舞台单位 → 164 px）。
  - `upper` 以 Incredibox 风格展示上半身。
  - `full` 展示全身。
- `panelCostume`：指定空槽位精灵使用哪个造型。`{}` 保留游戏默认的 beatboxer。
- `characters[i]`：`slug`（文件名）、可选的 `idle`（已放置但静音的造型；默认 `idle`，其次 `0`，再次第一个造型）以及可选的 `dy`（LD px，正值将该角色向下移动，例如顶部被裁切的高兜帽）。启用 `framing.fitTop: true` 时，未设置 `dy` 的角色会恰好向下移动至所有姿势均不超出画面顶部为止。
- `platform`：原作制作平台，会显示在制作人员名单中（默认 `Cocrea`）。

- `framing.slotUnits`（scratch 模式）：`Polo N` 精灵之间的 x 距离（Interbox 中为 64）。缩放比例随后由游戏自身布局计算（槽位间距 139.7 LD px，图集按 0.986 绘制），因此角色会保持相对槽位间距的原版尺寸（64 对应 k = 2.213）。旧版固定值 `k: 164 / 65`（Sprunke Kusoshi）按每个槽位宽度绘制一整张图集宽度，会导致角色偏大约 16%。
- `background: { mode: 'stage', slotY }`：按舞台坐标绘制背景以与角色对齐（`slotY` = Polo 槽位的 stage y）。不设置时背景图像会缩放至覆盖整个画面，导致大于舞台的背景被裁切或留边。请注意 `modName`（+ phase 标签）决定 `versionId`，因此不要重命名已安装的模组。

格式详情请参见仓库 `AGENTS.md` 中的 "PC Incredimod Format"。
