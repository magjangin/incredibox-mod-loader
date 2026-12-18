[한국어](README.ko.md) · [English](README.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> 이 문서는 영문 원본의 한국어 번역입니다.

# sb3 → Incredibox incredimod

**Sprunki 계열 Scratch 프로젝트**(`.sb3`; Cocrea / Scratch)를 PC판 Incredibox incredimod로 변환합니다. 변환 결과는 게임 내 **IMPORTED** 목록에 표시됩니다.

> 프로젝트의 아트와 사운드 저작권은 원작자에게 있습니다. 리믹스를 허용한 작품만 변환하고, 설정 파일에 원작자 크레딧을 남기며, 작업 폴더는 이 저장소 **바깥**에 두세요.

## 프로젝트 전제 조건
- 스프라이트 1–20(Stage 바로 다음)은 아이콘 순서대로 20명의 캐릭터입니다.
- `Icons` 스프라이트는 `NN-a`(기본) 및 `NN-c`(사용 중) 모양(costume)을 가집니다.
- 캐릭터는 `Loop 1` / `Loop 2` 신호(broadcast)에 반응합니다. 전역 `phase` 변수가 일반 세트 또는 호러 세트를 선택합니다.
- `Preview` 스프라이트가 커버 모양을, Stage가 배경(backdrop)을 가집니다.

## 요구 사항
- Node.js 22 이상 (전역 `fetch` 및 `WebSocket` 사용)
- Microsoft Edge 또는 Google Chrome (SVG 모양을 헤드리스로 렌더링)
- PATH에 `ffmpeg` (`libvorbis` 포함)

## 사용 방법
```powershell
# 한 번에 전체 실행: 추출, config.js 초안 생성(없을 때), 모든 phase 빌드, 설치
node convert.js "C:\Users\me\Downloads\project.sb3" --work H:\source\incredibox-work\my-mod --install
# config.js 수정 후: 재추출 없이 다시 빌드
node convert.js --work H:\source\incredibox-work\my-mod --install
```
`convert.js`는 각 phase마다 아트와 오디오를 병렬 실행합니다(`--phase <n>`으로 특정 phase 빌드, `--config <file>`로 다른 설정 사용). 개별 단계도 여전히 동작합니다:
```powershell
node prepare.js "C:\Users\me\Downloads\project.sb3" --work H:\source\incredibox-work\my-mod
node build-art.js   --work H:\source\incredibox-work\my-mod --phase 1
node build-audio.js --work H:\source\incredibox-work\my-mod --phase 1
node build-pack.js  --work H:\source\incredibox-work\my-mod --phase 1 --install
```
`--install`을 실행하기 전에 게임을 끄세요. 게임이 `localmods.json`을 다시 쓰므로, 게임 실행 중에 설치하면 설치 내역이 사라집니다. 따라서 `Incredibox*`가 실행 중일 때는 `--install`이 거부됩니다(`--force`로 무시 가능). 매번 `localmods.json.bak-<time>` 백업이 기록되며, 최신 5개가 보관됩니다.

`prepare.js`는 프로젝트에서 `config.js` 초안을 만듭니다(`autoconfig.js`): 템포는 저장된 `Delay`에서, 슬롯 간격과 높이는 `Polo N` 스프라이트에서, 배경과 커버는 현재 모양에서, 슬러그(slug)는 스프라이트 이름에서 가져옵니다. `TODO`로 표시된 줄(원작자, 출처, phase-2 템포)은 확인이 필요합니다. 기존 `config.js`가 있으면 유지됩니다.

| 스크립트 | 용도 |
| --- | --- |
| `convert.js` | 전체 파이프라인을 한 명령으로 실행 (prepare → art ∥ audio → pack, phase별) 및 소요 시간 표시 |
| `prepare.js` | sb3를 `<work>/src`에 추출하고 스프라이트 목록을 출력하며 `config.js` 초안 작성 (`autoconfig.js`) |
| `timeline.js` | 미니 Scratch 인터프리터: 각 캐릭터의 Loop 1/2 스크립트를 실행하고 모양 변경과 사운드를 기록. `node timeline.js <project.json> [phase]`로 요약 출력 |
| `build-art.js` | 프레임 JSON이 포함된 캐릭터 시트, 아이콘 시트, 배경 및 커버 생성 (`--measure-only`는 크기만 출력) |
| `build-audio.js` | Scratch의 중첩 재생을 재현하는 정확한 길이의 A/B 루프 생성 |
| `build-pack.js` | incredimod 팩(`<versionId>.json`) 빌드. `--install`로 설치하고 `localmods.json`에 등록 |
| `sb3-print.js` | 스프라이트의 스크립트를 읽기 쉬운 텍스트로 출력: `node sb3-print.js <project.json> "<sprite>"` |

## config.js
[`configs/sprunke-kusoshi.js`](configs/sprunke-kusoshi.js)를 참고하세요.
- `phases`: `loopSec`은 Scratch 딜레이에서 계산됩니다(`floor(60/BPM*16*20)/20`). `framesPerLoop` ≈ `loopSec × 24.2`. 배경도 함께 지정합니다.
- `framing`:
  - `scratch`는 원본 구도를 유지합니다(슬롯 너비 65 stage 단위 → 164 px).
  - `upper`는 Incredibox 스타일의 상반신을 보여줍니다.
  - `full`은 전신을 보여줍니다.
- `panelCostume`: 빈 슬롯 스프라이트의 어떤 모양을 쓸지 지정합니다. `{}`는 게임 기본 비트박서를 유지합니다.
- `characters[i]`: `slug`(파일명), 선택적 `idle`(배치되었지만 무음인 모양; 기본값 `idle`, 그다음 `0`, 그다음 첫 번째 모양), 선택적 `dy`(LD px, 양수면 해당 캐릭터를 아래로 이동 — 예: 상단이 잘리는 큰 후드). `framing.fitTop: true`를 설정하면 `dy`가 없는 캐릭터는 어떤 포즈도 프레임 상단 밖으로 나가지 않을 만큼만 아래로 이동됩니다.
- `platform`: 원작이 제작된 플랫폼으로 크레딧에 표시됩니다(기본값 `Cocrea`).

- `framing.slotUnits` (scratch 모드): `Polo N` 스프라이트 사이의 x 거리(Interbox에서는 64). 그러면 스케일은 게임 자체 레이아웃(슬롯 간격 139.7 LD px, 시트 그리기 배율 0.986)에서 결정되므로, 캐릭터가 슬롯 간격 대비 원래 크기를 유지합니다(64 기준 k = 2.213). 예전의 고정 값 `k: 164 / 65`(Sprunke Kusoshi)는 시트 너비당 슬롯 너비 1개로 그려 약 16% 너무 크게 나왔습니다.
- `background: { mode: 'stage', slotY }`: 배경을 스테이지 좌표로 그려 캐릭터와 정렬되도록 합니다(`slotY` = 폴로 슬롯의 stage y). 이 설정이 없으면 배경 이미지가 프레임을 덮도록 스케일링되어 스테이지보다 큰 배경이 잘리거나 여백이 생깁니다. `modName`(+ phase 라벨)이 `versionId`를 결정하므로 설치된 모드의 이름을 바꾸지 마세요.

포맷 상세 정보는 저장소의 `AGENTS.md` 내 "PC Incredimod Format"을 참고하세요.
