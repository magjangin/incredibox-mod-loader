'use strict';

/**
 * Multi-Mod 100-Character / 10-Polo Incredimod Builder
 *
 * Combines multiple 20-character sources (PC incredimod JSONs, Android APKs,
 * Electron ASAR ZIPs, or unpacked asset-v* directories) into a single PC
 * incredimod pack with unified master BPM/looptime, pitch-preserving ffmpeg
 * audio time-stretching, resampled animation timelines, and a stitched
 * game-picto.png strip.
 *
 * Usage:
 *   node scripts/build-100p-mod.js <config.json> [--install] [--force] [--keep-tmp]
 *
 * Needs ffmpeg (with libvorbis) and Python 3 + Pillow on PATH. Config fields are
 * documented in scripts/build-100p-mod.example.json and AGENTS.md section 3.0.4.
 * The output pack needs the ModLoader engine patch (modloader/engine-patch.js)
 * to show more than 20 icons / 7 polos.
 */

const fs = require('fs');
const path = require('path');
const {
  stableVersionId,
  toDataURL,
  isGameRunning,
  installIncredimod,
} = require('./lib/common');
const {
  checkTools,
  loadSource,
  runFfmpegStretch,
  runPool,
  getPngHeight,
  normalizeAndResampleAnimeJson,
  stitchImagesWithPython,
} = require('./lib/build-100p-helpers');

const AUDIO_CONCURRENCY = 8;
const CHARS_PER_SOURCE = 20;

async function main() {
  const args = process.argv.slice(2);
  const configPath = args.find((a) => !a.startsWith('--'));
  const doInstall = args.includes('--install');
  const force = args.includes('--force');
  const keepTmp = args.includes('--keep-tmp');

  if (!configPath) {
    console.error('Usage: node scripts/build-100p-mod.js <config.json> [--install] [--force] [--keep-tmp]');
    process.exit(1);
  }

  if (doInstall && !force && isGameRunning()) {
    console.error('ERROR: Incredibox is currently running. Close the game before --install (or pass --force).');
    process.exit(1);
  }

  const cfg = JSON.parse(fs.readFileSync(path.resolve(configPath), 'utf8'));
  if (!cfg.name || !cfg.workDir || !Array.isArray(cfg.sources) || cfg.sources.length === 0) {
    throw new Error('config needs "name", "workDir" and a non-empty "sources" array');
  }
  checkTools();
  const workDir = path.resolve(cfg.workDir);
  const tmpDir = path.join(workDir, 'tmp');
  const outDir = path.join(workDir, 'out');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const masterBpm = Number(cfg.bpm || 120);
  const masterLooptime = Number(cfg.looptime || 8000);
  const masterLoopSec = masterLooptime / 1000;
  const nbpolo = Number(cfg.nbpolo || 10);
  const useLd = cfg.spriteQuality ? cfg.spriteQuality === 'ld' : cfg.sources.length * CHARS_PER_SOURCE > 40;
  const iconSize = Number(cfg.iconSize || (useLd ? 68 : 112));

  console.log(
    `Building "${cfg.name}" (${cfg.sources.length} sources -> ${cfg.sources.length * CHARS_PER_SOURCE} chars, ${nbpolo} polos, ${masterBpm} BPM, ${masterLooptime}ms, ${useLd ? 'LD' : 'HD'})...`
  );

  // 1. Load all sources
  const loaded = [];
  const pictoPaths = [];
  const pictoCounts = [];
  const coverPaths = [];

  for (let sIdx = 0; sIdx < cfg.sources.length; sIdx++) {
    const srcCfg = cfg.sources[sIdx];
    const src = loadSource(srcCfg, workDir);
    // Optional: use only the first N characters of a source that has more than
    // 20 (e.g. Ancient Arvo has 23). The picto strip is still cut with the
    // original icon count so the cells stay aligned.
    src.pictoCount = src.characters.length;
    if (srcCfg.firstChars && src.characters.length > srcCfg.firstChars) {
      src.characters = src.characters.slice(0, srcCfg.firstChars);
    }
    console.log(
      `  [${sIdx + 1}/${cfg.sources.length}] ${src.label}: ${src.characters.length} chars, ${src.bpm} BPM, ${src.looptime}ms${src.doubleLoop ? ' (2x loop)' : ''}`
    );
    if (src.characters.length !== CHARS_PER_SOURCE) {
      throw new Error(`Expected ${CHARS_PER_SOURCE} characters in ${src.label}, got ${src.characters.length}`);
    }
    for (const ch of src.characters) {
      if (!ch.soundA) throw new Error(`${src.label}: no sound for ${ch.name}_a`);
      if (!ch.spriteHd && !ch.spriteLd) throw new Error(`${src.label}: no sprite sheet for ${ch.name}`);
    }
    if (!src.pictoBuf) throw new Error(`${src.label}: no game-picto image`);
    const pictoFile = path.join(tmpDir, `picto_${sIdx}.png`);
    fs.writeFileSync(pictoFile, src.pictoBuf);
    pictoPaths.push(pictoFile);
    pictoCounts.push(src.pictoCount);

    if (src.coverBuf) {
      const coverFile = path.join(tmpDir, `cover_${sIdx}.jpg`);
      fs.writeFileSync(coverFile, src.coverBuf);
      coverPaths.push(coverFile);
    }
    loaded.push(src);
  }

  // Master frames: config "totalframe", else enough for the source with the most
  // frames per master loop, so no source drops frames (5-Mod Mashup: 2 x 244 = 488).
  const autoHalf = Math.max(...loaded.map((s) => (s.doubleLoop ? s.totalframe : Math.ceil(s.totalframe / 2))));
  const masterTotalFrame = Number(cfg.totalframe || autoHalf * 2);
  console.log(`Master totalframe ${masterTotalFrame}${cfg.totalframe ? '' : ' (auto)'}; the largest source needs ${autoHalf * 2}.`);

  // 2. Stitch picto strip + mashup cover
  const outPicto = path.join(outDir, 'game-picto.png');
  const outCover = path.join(outDir, 'home-screen.jpg');
  const outIcon = path.join(outDir, 'icon.jpg');
  stitchImagesWithPython({
    pictoPaths,
    pictoCounts,
    coverPaths,
    outPicto,
    outCover,
    outIcon,
    iconSize,
  });

  // 3. Prepare audio stretch jobs + pack anime assets
  const pack = {};
  const animearray = [];
  const audioJobs = [];
  const audioDir = path.join(tmpDir, 'audio');
  fs.mkdirSync(audioDir, { recursive: true });

  let globalCharIdx = 0;
  for (let sIdx = 0; sIdx < loaded.length; sIdx++) {
    const src = loaded[sIdx];
    const prefix = `m${sIdx + 1}`;
    for (let cIdx = 0; cIdx < src.characters.length; cIdx++) {
      const ch = src.characters[cIdx];
      const numStr = String(++globalCharIdx).padStart(3, '0');
      const safeName = `${numStr}_${prefix}_${ch.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      // When doubleLoop=true (e.g. 200 BPM 4.8s -> 9.6s -> 8.0s):
      // combine A+B (or A+A if uniqsnd) into 1 master 8.0s loop, so final uniqsnd = true!
      const finalUniqSnd = src.doubleLoop ? true : ch.uniqsnd;

      const spriteHeightLd = getPngHeight(ch.spriteLd) || Math.round(getPngHeight(ch.spriteHd) / 2);
      const resampledJson = normalizeAndResampleAnimeJson(ch.json, {
        srcTotalFrame: src.totalframe,
        srcUniqSnd: ch.uniqsnd,
        doubleLoop: src.doubleLoop,
        masterTotalFrame,
        spriteHeightLd,
      });
      pack[`anime/${safeName}.json`] = {
        dataURL: toDataURL(Buffer.from(JSON.stringify(resampledJson), 'utf8')),
      };
      if (useLd) {
        pack[`anime/${safeName}-ld.png`] = {
          dataURL: toDataURL(ch.spriteLd),
        };
      } else {
        pack[`anime/${safeName}.png`] = {
          dataURL: toDataURL(ch.spriteHd),
        };
      }

      animearray.push({
        name: safeName,
        color: ch.color,
        uniqsnd: finalUniqSnd,
      });

      // Audio jobs
      const inA = path.join(audioDir, `${safeName}_in_a.${ch.soundA.ext}`);
      fs.writeFileSync(inA, ch.soundA.buf);

      if (src.doubleLoop) {
        const effSrcMs = src.looptime * 2;
        const ratio = effSrcMs / masterLooptime;
        let inputs = [inA, inA];
        if (!ch.uniqsnd && ch.soundB) {
          const inB = path.join(audioDir, `${safeName}_in_b.${ch.soundB.ext}`);
          fs.writeFileSync(inB, ch.soundB.buf);
          inputs = [inA, inB];
        }
        const outA = path.join(audioDir, `${safeName}_a.ogg`);
        audioJobs.push({ key: `sound/ogg/${safeName}_a.ogg`, inputs, ratio, targetSec: masterLoopSec, outPath: outA });
      } else {
        const ratio = src.looptime / masterLooptime;
        const outA = path.join(audioDir, `${safeName}_a.ogg`);
        audioJobs.push({ key: `sound/ogg/${safeName}_a.ogg`, inputs: [inA], ratio, targetSec: masterLoopSec, outPath: outA });
        if (!ch.uniqsnd && ch.soundB) {
          const inB = path.join(audioDir, `${safeName}_in_b.${ch.soundB.ext}`);
          fs.writeFileSync(inB, ch.soundB.buf);
          const outB = path.join(audioDir, `${safeName}_b.ogg`);
          audioJobs.push({ key: `sound/ogg/${safeName}_b.ogg`, inputs: [inB], ratio, targetSec: masterLoopSec, outPath: outB });
        }
      }
    }
  }

  console.log(`Stretching ${audioJobs.length} audio loops to ${masterLoopSec.toFixed(3)}s (${AUDIO_CONCURRENCY} parallel)...`);
  const t0 = Date.now();
  await runPool(audioJobs, AUDIO_CONCURRENCY, async (job) => {
    await runFfmpegStretch(job);
    pack[job.key] = { dataURL: toDataURL(fs.readFileSync(job.outPath)) };
  });
  console.log(`Audio done in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);

  // 4. Shared visuals (0_polo, game-bck, game-picto, cover/icon)
  const bckSource =
    loaded[cfg.backgroundSourceIndex ?? loaded.length - 1] || loaded.find((s) => s.bckBuf) || loaded[0];
  const poloSource = loaded.find((s) => (useLd ? s.poloLdBuf : s.poloHdBuf));
  if (!bckSource.bckBuf) throw new Error(`${bckSource.label}: no game-bck image (set backgroundSourceIndex)`);
  if (!poloSource) throw new Error(`No source has an empty-slot polo sprite (${useLd ? 'LD' : 'HD'})`);

  if (useLd) {
    pack['anime/0_polo-ld.png'] = { dataURL: toDataURL(poloSource.poloLdBuf) };
  } else {
    pack['anime/0_polo.png'] = { dataURL: toDataURL(poloSource.poloHdBuf) };
  }
  pack['image/game-bck.jpg'] = { dataURL: toDataURL(bckSource.bckBuf) };
  pack['image/game-picto.png'] = { dataURL: toDataURL(fs.readFileSync(outPicto)) };

  const coverDataURL = toDataURL(fs.readFileSync(outCover));
  const iconDataURL = toDataURL(fs.readFileSync(outIcon));
  pack['image/home-screen.jpg'] = { dataURL: coverDataURL };
  pack['image/icon.jpg'] = { dataURL: iconDataURL };
  pack['image/crew.jpg'] = { dataURL: iconDataURL };

  // 5. app.json
  const versionId = cfg.versionId || stableVersionId(cfg.name);
  const modDate = cfg.date || new Date().toISOString().slice(0, 10);
  const formats = [useLd ? 'ld' : 'hd', 'ogg'];

  const appJson = {
    name: cfg.name,
    date: modDate,
    looptime: masterLooptime,
    bpm: masterBpm,
    totalframe: masterTotalFrame,
    nbpolo,
    bonusloopA: true,
    bonusendloopA: true,
    colors: cfg.colors || ['#14141c', '#222230', '#38384e', '#4f4f6e', '#6d6d96', '#9a9ac4'],
    animearray,
    bonusarray: [],
    credit: {
      crewname: cfg.crew || 'Mashup 100p',
      process: loaded.map((s) => `${s.label} (${s.bpm} BPM)`),
      thanks: 'Built with Incredibox ModLoader 100p Builder',
    },
    format: formats,
    modders: cfg.modders || ['Mashup 100p'],
  };

  pack['app.json'] = { dataURL: toDataURL(Buffer.from(JSON.stringify(appJson), 'utf8')) };

  const packStr = JSON.stringify(pack);
  const packBytes = Buffer.byteLength(packStr, 'utf8');
  const packOut = path.join(outDir, `${versionId}.json`);
  fs.writeFileSync(packOut, packStr, 'utf8');
  console.log(
    `Built pack ${packOut} (${Object.keys(pack).length} files, ${(packBytes / (1024 * 1024)).toFixed(2)} MB, versionId=${versionId}).`
  );

  if (doInstall) {
    const { dest, count, pruned } = installIncredimod({
      packFile: packOut,
      entry: {
        version: versionId,
        name: cfg.name,
        crew: cfg.crew || 'Mashup 100p',
        modders: cfg.modders || ['Mashup 100p'],
        date: modDate,
        icon: iconDataURL,
        format: formats,
        size: packBytes,
        modio: false,
      },
    });
    console.log(
      `Installed "${cfg.name}" (version=${versionId}) -> ${dest} (localmods: ${count} entries${pruned ? `, ${pruned} old backups removed` : ''})`
    );
  }

  // Decoded pictos, covers and audio are only needed while building.
  if (!keepTmp) fs.rmSync(tmpDir, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
