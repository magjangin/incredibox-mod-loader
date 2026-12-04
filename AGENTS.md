# Incredibox ModLoader

---

## 1. Target Game & Version
- **Game:** Incredibox (Steam PC, v1.2.9)
- **Install Path:** `H:\steam\steamapps\common\Incredibox\Incredibox_steam.exe`
- **Modded Runtime Path:** `H:\steam\steamapps\common\Incredibox\Modded\`
- **Runtime:** Electron (`electron-builder` NSIS portable wrapper containing `$PLUGINSDIR\app-64.7z`, which holds `Incredibox.exe` + `resources\app.asar`)
- **Electron Fuses:** `EnableEmbeddedAsarIntegrityValidation=disabled`, `OnlyLoadAppFromAsar=disabled`, `EnableNodeOptionsEnvironmentVariable=enabled`, `EnableNodeCliInspectArguments=enabled`, `RunAsNode=enabled`
- **Version pinning: none.** Steam appid 1545450, buildid 21134016, `AutoUpdateBehavior 0` (auto-update ON); no DepotDownloader download and no `.acf` lock. An update restores the original `Incredibox_steam.exe` (re-run the installer / `setup-game.ps1`). If an update changes `script.min.js`, the engine patch (§3.0.4) checks that each pattern matches exactly once and otherwise leaves the vanilla script in place, so the game still starts (only >20-icon packs lose their layout).
- **Runtime backend:** not Unity (no Mono / Il2Cpp). The game logic is obfuscated JavaScript: `resources\app\src\js\script.min.js` (obfuscator.io string array, see §3.0.2 for decoding) and `src/elec-index.js` (main process). Readable copies are made on demand in a scratch folder, never committed.
- **ModLoader version:** `LOADER_VERSION` in `modloader/main.js` (0.4.3). The installer takes its assembly version from it, and the badge shows it.

---

## 2. Design & Rationale
- **Bootstrap Approach (Method A):** Unpacks `app-64.7z` once into `Modded\` and unpacks `resources\app.asar` (985 files) to `resources\app\` (renaming `app.asar` to `app.asar.bak`). This avoids 204MB self-extraction on every launch and allows direct modification without ASAR repacking.
- **Entry Hook & Steam Bypass:** `resources\app\package.json` `"main"` is changed from `src/elec-index.js` to `modloader/main.js`, which preserves `console` methods before `src/elec-index.js` obfuscation overwrites them, sets `PORTABLE_EXECUTABLE_DIR` and `--arg=arp` (`btoa(electron.vars.arg) === "YXJw"` required by `script.min.js`), scans `Mods/` and `ApkMods/` next to `Incredibox.exe`, attaches `BrowserWindow` hooks (`F12` / `Ctrl+Shift+I` DevTools + `dom-ready` renderer injection + `app.html?v=<versionId>` auto-redirect to unpacked APK mods), and then `require('../src/elec-index.js')`.
- **APK Mod Playback (100-char / 10-polo):** vanilla PC Incredibox v1.2.9 hardcodes 20 icons and 7 polos in `script.min.js` (since ModLoader 0.3.0 the engine patch in §3.0.4 lifts that for PC packs; APK mods still run their own engine). `unpack-apk-mod.js` extracts `assets/www/` (neutralizing `cordova.js` so `DOMContentLoaded` runs on desktop) into `Modded\ApkMods\<ModName>\`. `modloader/renderer.js` provides `F10` launch/return controls, 90% default screen scaling, a 20×5 centered picto grid with 5-icon group gaps (`layoutApkPictos`), and (0.3.1) a home-screen "back to PC" button (`addApkHomeBackButton`, §3.0.1).

---

## 3. Key Files
- `modloader/main.js` — Main-process bootstrap, `Mods/` scanner, logger (`Mods/modloader.log`), DevTools shortcut, and renderer injector.
- `modloader/engine-patch.js` — PC engine patch (V5) for >20 icons / configurable `nbpolo`, async loopback HTTP `userData` streaming, `transitionend`/`animationend` fallback timers, and safe `m4` completion (§3.0.4). Pure `patchEngineSource(text)` + `ensurePcEnginePatched(srcDir, logger)`, called by `main.js` before `elec-index.js` loads. `main.js` `require`s it, so every deploy must copy the whole `modloader\` folder (setup and installer both do).
- `modloader/preload.js` — Sandbox-safe preload (uses only `require('electron')`) registered via `session.setPreloads` / `registerPreloadScript` alongside the game's original `src/elec-preload.js` to expose `window.__ML_BRIDGE__` IPC helpers.
- `modloader/renderer.js` — Renderer `window.IncrediboxModLoader` API, CSS/JS mod executor, bottom-left badge (toggleable), `F10` overlay (windowed-start / badge / fullscreen / reload / DevTools / folder shortcuts / PC packs quick launch / APK & JS mods), APK-mode scaling/replay-seek fix, and the PC 100p picto grid (`window.__mlLayoutPcPictos`). It is injected as one string by `executeJavaScript`, so it must stay a single self-contained file.
- `scripts/extract-asar.js` — Zero-dependency Node.js ASAR extractor (`extractAsar(asar, dest, subDir?)`). Rejects unsafe entry names, skips `unpacked` and `link` entries.
- `scripts/setup-game.ps1` — Automated extractor/installer using Bandizip (`bz.exe`) + Node.js. `-GameDir` auto-detects via `HKCU\Software\Valve\Steam\SteamPath` + `steamapps\libraryfolders.vdf`; `-TargetDir` defaults to `<GameDir>\Modded`; `-Bandizip` defaults to `$env:BANDIZIP` > Program Files > PATH.
- `scripts/lib/common.js` — Shared `stableVersionId` / `parseAppJs` / `findBandizip` / `findGameDir` / `findModdedDir` (env overrides: `BANDIZIP`, `INCREDIBOX_DIR`), data-URL helpers, `isGameRunning()` and `installIncredimod()` (§3.1). **`stableVersionId` must never change**: existing `apkmod.json` `versionId`s (e.g. `Armed` = 9533019) and imported `incredimods/<versionId>.json` depend on it for the `app.html?v=` redirect.
- `scripts/import-apk.js` — Converts Android Incredibox mod APKs (`assets/www/asset-v*`) into PC `incredimods/<versionId>.json` + `localmods.json` entries under `%APPDATA%\Incredibox\incredimods\`. Keeps the APK's `nbpolo`. Refuses while the game runs (`--force` overrides).
- `scripts/unpack-apk-mod.js` — Extracts full `assets/www/` from Android mod APKs into `Modded\ApkMods\<ModName>\` for 100-character / custom-engine playback via the ModLoader `F10` overlay.
- `scripts/sb3-to-incredimod/` — Converts a Sprunki-style Scratch `.sb3` into a PC incredimod: Scratch timeline interpreter, headless-Edge SVG rendering, ffmpeg A/B loops, and the pack installer.
- `scripts/build-100p-mod.js` — Multi-mod 100-character / 10-polo incredimod builder combining PC incredimods, APKs, ASAR ZIPs, and unpacked dirs into one unified-BPM pack. Config template: `scripts/build-100p-mod.example.json` (§3.0.4).
- `installer/IncrediboxModLoaderInstaller.cs` + `scripts/build-installer.ps1` — Single-exe GUI/CLI installer (no Node/Bandizip needed on Windows 11), see §3.0.0.
- `launcher/IncrediboxLauncher.cs` — Steam `Incredibox_steam.exe` replacement that starts `Modded\Incredibox.exe`.
- `mods-example/hello-mod/` — Sample mod manifest (`mod.json`) and `renderer.js`.

---

## 4. Build / Deploy Command
Single-exe installer (for users): `powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` → `build\IncrediboxModLoader-Setup.exe` (GUI, or `--install|--uninstall|--status [--game-dir <dir>] [--target <dir>] [--no-launcher]`). Rebuild it after any change in `modloader\` (the loader files are embedded). Offline test: a fake game dir under `H:\source\incredibox-work\` with a **hardlink** to `Incredibox_steam.original.exe` plus a copy of the launcher `Incredibox_steam.exe`, then `--install --game-dir <dir>` and `--status`; delete the dir afterwards (removing a hardlink does not touch the original).

Script install (dev):
```powershell
powershell -ExecutionPolicy Bypass -File "h:\source\repos\incredibox\scripts\setup-game.ps1"
```
Launch: `H:\steam\steamapps\common\Incredibox\Modded\Incredibox.exe`

sb3 → incredimod (close the game first):
```powershell
node scripts\sb3-to-incredimod\convert.js "C:\path\project.sb3" --work H:\source\incredibox-work\<name> --install
```

100-char / 10-polo mashup builder (close the game first; needs ffmpeg + Python/Pillow; start from `scripts\build-100p-mod.example.json`):
```powershell
node scripts\build-100p-mod.js H:\source\incredibox-work\mashup-100p\config.json --install
```

APK → PC incredimod (close the game first; needs Bandizip):
```powershell
node scripts\import-apk.js "C:\path\mod.apk"
```

---

## 주제별 상세 문서 (`docs/handover/`)

| 문서 | 언제 읽는가 |
|---|---|
| [subsystems.md](docs/handover/subsystems.md) | Steam 런처, 단일 exe 인스톨러, APK 모드 격리, PC 포맷, `.sb3` 변환, 100-Icon/10-Polo 엔진 패치를 볼 때 |
| [gotchas-and-history.md](docs/handover/gotchas-and-history.md) | 규약/주의점, 검증 상태, 실패한 시도(Dead Ends), 다음 계획을 볼 때 |
