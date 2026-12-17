[한국어](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> This is a translation of the Korean README. Linked documents are written in Korean.

# Incredibox ModLoader

**A mod loader for the PC (Steam) version of Incredibox.**
It injects JS/CSS mods, extends the engine so that **100-character / 10-Polo** mods can run on the PC version too, and lets you run Android mod APKs on PC as they are.

> ⚠️ This repository does not contain any game files. You need a legitimately owned copy of Incredibox purchased on Steam.
> This is an unofficial fan project and is not affiliated with So Far So Good (the developer of Incredibox).

## Key features

| Feature | Description |
| --- | --- |
| 🧩 JS/CSS mods | Just create `Mods/<mod>/mod.json` to inject scripts and styles into the renderer; main process scripts are supported too |
| 💯 100 characters / 10 Polos (PC version) | Lifts the 20-icon / 7-Polo limit so PC mod packs can have up to 100 characters (20 × 5 rows) and 10 Polos. Includes a mashup builder that merges several mods into one |
| 📱 Run Android mod APKs | Unpacks the web assets of an APK and runs them on PC — automatically lays out 100-character icons in a 20×5 grid, with adjustable screen scale |
| 🎛️ F10 overlay | Shows the list, status and errors of installed mods; launch APK mods (Play) / return to the PC version |
| 🛠️ Developer tools | DevTools with `F12` or `Ctrl+Shift+I`, log in `Mods/modloader.log` (the previous run is in `modloader.prev.log`) |
| ⚡ Fast startup | Extracts the 204MB self-extracting archive once into the `Modded\` folder instead of every launch |

## Requirements

- Windows 11 + **Incredibox (Steam, verified on v1.2.9)**
- If you only use the installer exe, no other programs are needed.
  - On Windows 10, the built-in `tar.exe` may not be able to extract 7z, so install [7-Zip](https://7-zip.org) or [Bandizip](https://www.bandisoft.com/bandizip/) (the installer finds and uses it automatically).
- To install with the scripts or use the APK tools: [Node.js](https://nodejs.org/) 18 or later + [Bandizip](https://www.bandisoft.com/bandizip/) (`bz.exe`)
- To use the mashup builder or the Scratch converter: additionally [ffmpeg](https://ffmpeg.org/) (on PATH); the mashup builder also needs Python 3 + Pillow (`pip install pillow`)

## Installation (installer exe — recommended)

1. Download and run `IncrediboxModLoader-Setup.exe`. (To build it yourself: `powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` → `build\IncrediboxModLoader-Setup.exe`)
2. Check that the game folder is detected automatically. If it is not found, click **Browse...** and choose the folder that contains `Incredibox_steam.exe`.
3. Click **Install / Update** (takes about 10 seconds). When it finishes, just press ▶ Play in Steam.

- **Uninstall (restore original)**: Restores the Steam executable to the original. `Modded\` (mods and APK save data) is left in place.
- When Steam updates the game or verifies its integrity, the launcher is overwritten with the original, so run the installer again.
- Command line: `IncrediboxModLoader-Setup.exe --install [--game-dir <folder>] [--target <folder>] [--no-launcher]`, `--uninstall`, `--status`

## Installation (scripts — for development)

```powershell
git clone https://github.com/magjangin/incredibox-mod-loader.git
cd incredibox-mod-loader
powershell -ExecutionPolicy Bypass -File scripts\setup-game.ps1
```

- It **automatically finds** the Incredibox install path from your Steam library, and Bandizip from Program Files/PATH.
- If they are not found, specify them yourself: `-GameDir "<install path>"`, `-Bandizip "<path to bz.exe>"`, `-TargetDir "<extraction location>"` (default `<GameDir>\Modded`)

Once installation is done, **just press ▶ Play in Steam as usual**.
Setup replaces `Incredibox_steam.exe` with a small launcher (the original is kept as `Incredibox_steam.original.exe`), and the launcher runs `Modded\Incredibox.exe`.
If you see the badge `ModLoader v0.3.1 (… JS, … APK) [F10]` in the lower-left corner, the game was started through the mod loader.

| Situation | How |
| --- | --- |
| Run the original (vanilla) game just once | Hold **Shift** while pressing Play in Steam |
| Install without the launcher | `setup-game.ps1 -NoLauncher` (in this case, run `Modded\Incredibox.exe` directly) |
| Revert to the original state | `setup-game.ps1 -Uninstall` (restores the original exe, leaves `Modded\` in place) |
| After Steam updates the game or verifies its integrity | The launcher has been overwritten with the original, so run `setup-game.ps1` again |

## Shortcuts

| Key | Action |
| --- | --- |
| `F10` (or click the badge) | Open/close the mod overlay |
| `F12` / `Ctrl+Shift+I` | DevTools |

## Creating mods

`<GameDir>\Modded\Mods\my-mod\mod.json`:

```json
{
  "id": "my-mod",
  "name": "My Mod",
  "version": "1.0.0",
  "author": "you",
  "description": "What the mod does",
  "renderer": "renderer.js",
  "css": "style.css",
  "main": "main.js",
  "enabled": true
}
```

| Field | Runs in | Description |
| --- | --- | --- |
| `renderer` | Game page | Script body that receives two arguments, `ModLoader` (API) and `mod` (metadata) |
| `css` | Game page | Injected as a `<style>` tag |
| `main` | Electron main process | Loaded with `require`. If it exports a function, it is passed `{ app, BrowserWindow, ipcMain, logger, mod, loaderVersion }` |
| `enabled` | — | Skipped if `false`. Also skipped if the folder name starts with `.`/`_` |

```js
// renderer.js
ModLoader.log(mod.id, '안녕하세요!');
```

Renderer API (`window.IncrediboxModLoader`): `version`, `mods`, `apkMods`, `isApkMode`, `log(modId, ...args)`, `launchApkMod(id)`, `backToPc()`, `toggleOverlay()`

Example: [`mods-example/hello-mod`](mods-example/hello-mod)

## Android mod APKs

Unpacks the APK together with the web engine it contains and runs it exactly as the original Android version does.

```powershell
node scripts\unpack-apk-mod.js "C:\path\to\mod.apk"
```

It is extracted to `Modded\ApkMods\<mod name>\`; in the game, launch it with `F10` → **Play** (or ▶ on the same mod in the IMPORTED list). Adjust the screen scale with `-`/`+` in the overlay, and return with **Back to PC Incredibox** (or by closing the window). The Android engine lacks the PC version's mod list and credits buttons, so from 0.3.1 the loader adds a **← (back to PC)** button of the same design to the upper-left corner of the APK home screen.

- APK mods run in **a separate window with separate storage**. Their save data (mixes, language setting) does not mix with the PC version's.
- Mixes made in an APK mod are automatically backed up to `ApkMods\<mod>\saves\` (`backup-latest.json`, and `backup-archive.json`, which keeps everything, including deleted mixes).
- To restore from a backup, put a JSON file in the form `{"key": "mix-…", "value": "<value from the backup>"}` into `ApkMods\<mod>\restore\` and launch that mod.

> Note: This script raises the recording length limit (`recmaxloop`) to 999 loops and disables the Android-only `cordova.js`.

To import it into the PC version's mod list, use `node scripts\import-apk.js "<mod.apk>"` (registers it in `%APPDATA%\Incredibox\incredimods\`; run it with the game closed). If a mod with the same name has been extracted with `unpack-apk-mod.js`, pressing ▶ opens it in the APK window.

## Scratch (Sprunki) projects → Incredibox mods

Converts Sprunki-style projects (`.sb3`) from Cocrea/Scratch into mods for the PC version of Incredibox. Character animations are reproduced by simulating the original scripts, and for sound, the sounds that play layered in the original are mixed as they are into A/B loops of exact length. Everything is drawn with the same composition as the original, and the result is registered in the **IMPORTED** list.

```powershell
node scripts\sb3-to-incredimod\convert.js "<project.sb3>" --work "<work folder outside the repository>" --install
```

If there is no `config.js`, it analyzes the project and creates one automatically (tempo, slot spacing, background, cover, character names). Please check the lines marked `TODO`, such as the original author and source. Installation is refused while the game is running (because the game overwrites `localmods.json`).

> Only convert projects that allow remixing, and keep the original author's credits. Do not upload the original files or the converted output to the repository. Details: [scripts/sb3-to-incredimod/README.md](scripts/sb3-to-incredimod/README.md)

## 100-character / 10-Polo mashups (PC version)

From mod loader 0.3.0, the PC version's engine (`script.min.js`) is patched once on the first run (the original is kept as `script.min.js.orig`) to lift the 20-icon / 7-Polo limit. If a mod pack's `app.json` has more than 20 characters, the icons are laid out in multiple rows of 20, and as many Polos appear as the `nbpolo` value. Regular mods and the base version are unchanged (only the recording length limit is raised to about 9999 seconds).

To merge several 20-character mods (installed PC mods, Android APKs, packed Electron builds, extracted `asset-v*` folders) into one, use the mashup builder. Even when the BPMs differ, it matches the tempo while keeping the pitch, and re-aligns the animation frames as well.

1. Copy [`scripts/build-100p-mod.example.json`](scripts/build-100p-mod.example.json) to a work folder outside the repository and edit the name, `workDir` and source paths.
2. Close the game and run:

```powershell
node scripts\build-100p-mod.js "<work folder>\config.json" --install
```

- Each source must have exactly 20 characters. Five sources make 100 characters.
- Above 40 characters, LD (low-resolution) sprites are used by default, cutting memory and pack size to a quarter (change this with `spriteQuality`).
- Intermediate files (`<workDir>\tmp`) are deleted when the build finishes. To keep them, use `--keep-tmp`.
- Detailed settings and caveats: [AGENTS.md](AGENTS.md) §3.0.4

> When merging mods made by other people, keep the original authors' credits (`crew`, `modders`), and get the original authors' permission before distributing the result.

## How it works

```
Incredibox_steam.exe (NSIS) ─▶ app-64.7z ─▶ Modded\Incredibox.exe + resources\app.asar
                                                         │ extract-asar.js
                                                         ▼
                                   resources\app\package.json  "main": "modloader/main.js"
                                                         │
modloader/main.js ── scans Mods/·ApkMods/, logging, DevTools shortcuts, fixes Steam launch arguments
        │           injects renderer.js + mod code on dom-ready
        │           engine-patch.js: one-time patch of script.min.js (100 characters / 10 Polos)
        └─▶ require('../src/elec-index.js')   (starts the original game)
```

For the detailed design intent and caveats, see [AGENTS.md](AGENTS.md).

## Project structure

```
launcher/         Launcher that takes the place of the Steam executable (C#, built with the .NET Framework csc during setup)
installer/        Single-exe installer (C#, built with scripts/build-installer.ps1)
modloader/        Main process bootstrap (main.js), engine patch (engine-patch.js), renderer API and overlay (renderer.js)
scripts/          setup-game.ps1, build-installer.ps1, extract-asar.js, unpack-apk-mod.js, import-apk.js,
                  build-100p-mod.js(+ example.json), lib/common.js
scripts/sb3-to-incredimod/   Scratch (.sb3) → Incredibox mod converter
mods-example/     Sample mod
```

## Troubleshooting

- **The badge does not appear** → The game was started as the original. Make sure you were not holding Shift and that a Steam update did not overwrite the launcher, then run `setup-game.ps1` again. The log is in `Modded\Mods\modloader.log`
- **Incredibox/Bandizip not found** → Specify the `-GameDir` and `-Bandizip` arguments, or the environment variables `INCREDIBOX_DIR` and `BANDIZIP`
- **Not working after a game update** → Run the installer (or `setup-game.ps1`) again (it re-extracts the Modded folder and reinstalls the loader)
- **Only 20 icons appear for a 100-character mod** → Check the `[EnginePatch]` lines in `Modded\Mods\modloader.log`. If it says `Skipping`, the patch location changed due to a game update, so the game runs with the default engine.
- **The install script stops with "Incredibox is running"** → Close the game and run it again (if the game is running, it overwrites `localmods.json` and the installation is lost). If you really need to, use `--force`.
