# Incredibox ModLoader (AGENTS.md)

Steam PC용 Incredibox(v1.2.9) 비파괴 ModLoader(`LOADER_VERSION` 0.4.3), APK 모드 격리 실행기, Scratch `.sb3` → Incredimod 변환기 및 100-아이콘/10-폴로 매시업 빌더 프로젝트.  
Unity가 아닌 Electron 기반(`electron-builder` NSIS 래퍼 내 `app-64.7z`, 난독화 JS `script.min.js` / `elec-index.js`)이며, Steam AppID `1545450` / BuildID `21134016`(`AutoUpdateBehavior 0`, 버전 고정 없음) · 설치 경로 `H:\steam\steamapps\common\Incredibox\Modded\` 기준으로 인게임 검증 완료(v0.4.3 V5, `6-Mod Mashup 120p` 120캐릭터 로딩 포함).

---

## 핵심 불변 규칙 (Always-On Invariants)
1. **에이전트 게임 직접 실행 금지:** 에이전트는 테스트 목적으로 게임을 실행·종료·클릭하지 않는다. 빌드·배포·오프라인 검증까지만 수행하고 인게임 체크리스트를 사용자에게 인계한다.
2. **`stableVersionId` 불변 & `renderer.js` 단일 파일 유지:** `scripts/lib/common.js`의 `stableVersionId`는 기존 `apkmod.json` 및 `incredimods/<versionId>.json`의 `app.html?v=` 리다이렉트 키이므로 절대 변경 금지. `modloader/renderer.js`는 `executeJavaScript` 단일 문자열로 주입되므로 자기완결적 단일 파일로 유지한다.
3. **`modloader\` 전체 배포 & 샌드박스 `preload.js` 준수:** `main.js`가 `engine-patch.js` 등을 `require`하므로 수동 재배포 시 `modloader\*.js` 전체를 복사한다. `webPreferences.preload` 교체나 `require('path')` 사용 금지(순수 `electron`만 쓰는 `modloader/preload.js`를 `session.setPreloads`/`registerPreloadScript`로 등록).
4. **오버레이 XSS 방어 & 대용량 JSON 스트리밍:** `renderer.js`의 모든 모드/APK 메타데이터는 `innerHTML` 전 `escapeHtml` 필수. 100 MB+ 팩은 동기 IPC(`sendSync`)·`registerStreamProtocol` 대신 토큰 보호 루프백 HTTP(`startPackServer()`) + `fetch` 사용(`res.on('close')` + `!res.writableEnded`).
5. **팩 설치 시 게임 종료 확인 & 백업 보존:** `import-apk.js`·`sb3-to-incredimod`·`build-100p-mod.js`는 `Incredibox*` 실행 중 설치를 거부한다(`--force` 예외). `localmods.json.bak-<timestamp>`는 파일명 시각 기준 최신 5개를 보존하고, `unpack-apk-mod.js` 재실행 시 `saves/`·`restore/`는 유지한다.
6. **작업물 분리 & `tar` 실행 주의:** `.sb3`/변환 에셋·난독화 해제 사본은 레포 밖(`H:\source\incredibox-work\`)에만 두고 커밋 금지. Git Bash의 GNU `tar`는 `H:` 경로를 못 읽으므로 `System32\tar.exe`(bsdtar) 또는 PowerShell에서 실행한다.

---

## 빌드 · 테스트 · 실행
- **단일 EXE 인스톨러 빌드 (`modloader\` 수정 후 재빌드 필수):** `powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` → `build\IncrediboxModLoader-Setup.exe` (`--install|--uninstall|--status [--game-dir <dir>] [--target <dir>] [--no-launcher]`)
- **개발자 설치 / 로더 빠른 재배포:** `powershell -ExecutionPolicy Bypass -File "h:\source\repos\incredibox\scripts\setup-game.ps1"` / `modloader\*.js` → `H:\steam\steamapps\common\Incredibox\Modded\resources\app\modloader\`
- **게임 실행 경로(사용자 확인용):** `H:\steam\steamapps\common\Incredibox\Modded\Incredibox.exe` (Steam `Incredibox_steam.exe` 런처가 자동 연결, `Shift` 유지 시 원본 실행)
- **컨버터/매시업 CLI (게임 종료 상태):**
  - `.sb3` → PC 팩: `node scripts\sb3-to-incredimod\convert.js "<project.sb3>" --work H:\source\incredibox-work\<name> --install`
  - 100p/120p 매시업: `node scripts\build-100p-mod.js <config.json> --install`
  - APK → PC 팩 / 언팩: `node scripts\import-apk.js "<mod.apk>"` / `node scripts\unpack-apk-mod.js "<mod.apk>"`

---

## 상세 문서 라우팅 (`docs/handover/`)
| 문서 | 내용 및 참조 시점 |
|---|---|
| [architecture-and-files.md](docs/handover/architecture-and-files.md) | 대상 게임/버전/Electron Fuses, 부트스트랩 설계(Method A), 주요 파일 14종 상세, 전체 빌드·오프라인 테스트 명령 |
| [subsystems.md](docs/handover/subsystems.md) | Steam 런처, 단일 EXE 인스톨러, APK 스토리지 격리·복구·홈 복귀 버튼, PC 포맷 리버싱, `.sb3` 변환기, V5 100p 엔진 패치·매시업 인덱스 |
| [gotchas-and-history.md](docs/handover/gotchas-and-history.md) | 컨벤션/주의점, 검증 상태 및 기법, 실패 이력(Dead Ends), 버전별 완료·후속 계획 |
| [README.md](README.md) | 프로젝트 사용자 개요 및 기본 안내 |
| [scripts/sb3-to-incredimod/README.md](scripts/sb3-to-incredimod/README.md) | Scratch `.sb3` → Incredimod 변환 파이프라인 세부 문서 |
