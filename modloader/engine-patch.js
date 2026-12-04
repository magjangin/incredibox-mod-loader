'use strict';

// ---------------------------------------------------------------------------
// PC engine patch: more than 20 icons and a configurable nbpolo in script.min.js
//
// PC v1.2.9 script.min.js already uses the dynamic variables lQ (icon count) and
// pQ (polo count) in every game, audio and mix loop. Only 5 spots hardcode the
// 20-icon / 7-polo layout. Patching them once (with a .orig backup and a version
// marker) lets any PC incredimod with more than 20 characters or nbpolo != 7 run
// natively in the PC window. Standard 20-icon / 7-polo versions behave as before,
// except for the longer recording limit (patch 2).
//
// Every patch must match exactly once. If the game changes and one does not,
// nothing is written and the vanilla script is kept (or restored).
// ---------------------------------------------------------------------------

const fs = require('fs');
const path = require('path');

// Bump the version suffix whenever PATCHES change: an older marker triggers a
// re-patch from script.min.js.orig on the next launch.
const MARKER = '/*INCREDIBOX_MODLOADER_100P_V5*/';
const MARKER_PREFIX = '/*INCREDIBOX_MODLOADER_100P_';

const PATCHES = [
  {
    // m2(): `lQ = animearray.length > 20 ? 20 : lQ` -> no cap.
    // 'animearray' is a hex-escaped literal in the obfuscated source.
    name: 'unlock-icon-cap',
    re: /lQ=\(lQ=px\['\\x61\\x6e\\x69\\x6d\\x65\\x61\\x72\\x72\\x61\\x79'\]\[([^\]]+)\]\)\>0x14\?0x14:lQ/g,
    rep: "lQ=(lQ=px['\\x61\\x6e\\x69\\x6d\\x65\\x61\\x72\\x72\\x61\\x79'][$1])",
  },
  {
    // pV(): `pQ = 7` -> app.json nbpolo (default 7). Also raises the recording
    // limit to >= 9999 s / >= 999 loops for every version, and defaults a missing
    // recminloop to 2 and recmintime to round(looptime s) * recminloop.
    name: 'dynamic-nbpolo-and-recmaxloop',
    re: /\bpQ=0x7\b/g,
    rep: 'pQ=(px&&(px.recmaxloop=Math.max(999,Math.ceil(9999000/(px.looptime||8000))),px.recminloop=px.recminloop||2,px.recmintime=px.recmintime||Math.round((px.looptime||8000)/1000)*px.recminloop),px&&px.nbpolo>0?px.nbpolo:0x7)',
  },
  {
    // window.onresize: polo width = W / 6.8 (7 polos). Scale it for pQ > 7 and
    // shrink the effective stage height `ak` by the same ratio, so 10 polos keep
    // the vanilla headroom instead of becoming smaller.
    name: 'polo-width-6.8',
    re: /\baq=6\.8\b/g,
    rep: 'aq=(pQ>7?pQ-0.2:6.8),ak*=(aq/6.8)',
  },
  {
    name: 'polo-width-6.3',
    re: /\baq=6\.3\b/g,
    rep: 'aq=(pQ>7?pQ-0.5:6.3),ak*=(aq/6.3)',
  },
  {
    // window.onresize: let modloader/renderer.js lay out > 20 pictos on every resize.
    name: 'resize-picto-hook',
    re: /\bpoloBlocGapX=av\/0x2,/g,
    rep: '(window.__mlLayoutPcPictos&&window.__mlLayoutPcPictos(lQ,pQ)),poloBlocGapX=av/0x2,',
  },
  {
    // tv(): stream userData JSON files asynchronously over loopback HTTP (127.0.0.1)
    // instead of blocking renderer + main with 100 MB+ synchronous IPC or DataPipe
    // deadlocks in Electron 24 custom protocols; fall back to readUserFile.
    name: 'async-userfile-http',
    re: /if\(electron\[NF\(0x1a9\)\]&&electron\[NF\(0x1a9\)\]\[NF\(0xc6c\)\]\)[\s\S]*?else a9\(new Error\('\\x49\\x50\\x43\\x20\\x6d\\x69\\x73\\x73\\x69\\x6e\\x67'\)\);/g,
    rep:
      "var __ml=window.__ML_BRIDGE__,__p=String(a6.path||''),__f=String(a6.file||''),__isPack=__p==='incredimods'&&/^\\d+\\.json$/i.test(__f);" +
      "var __runSync=function(){try{if(electron[NF(0x1a9)]&&electron[NF(0x1a9)][NF(0xc6c)]){" +
      "var ab=electron[NF(0x1a9)][NF(0xc6c)]({'path':a6.path,'file':a6.file});" +
      "if(ab&&ab.data){if(__isPack&&__ml&&__ml.log)__ml.log('info','[Loader] Loaded '+__p+'/'+__f+' (sync)');a8({'data':JSON.parse(ab.data)});}" +
      "else if(ab&&ab.notfound){a8({'notfound':1});}" +
      "else{var __msg=(ab&&ab.msg)||'IPC read';if(__ml&&__ml.log)__ml.log('error','[Loader] IPC read failed for '+__p+'/'+__f+': '+__msg);a9(new Error(__msg));}" +
      "}else{a9(new Error('IPC missing'));}}catch(__e){if(__ml&&__ml.log)__ml.log('error','[Loader] Sync read threw for '+__p+'/'+__f+': '+(__e&&__e.message||__e));a9(__e);}};" +
      "var __base='';try{__base=__ml&&typeof __ml.getPackBaseUrl==='function'?String(__ml.getPackBaseUrl()||''):'';}catch(_){__base='';}" +
      "if(__base&&typeof fetch==='function'){" +
      "var __t0=Date.now(),__ctrl=typeof AbortController==='function'?new AbortController():null,__timer=__ctrl?setTimeout(function(){__ctrl.abort();},30000):null;" +
      "if(__isPack&&__ml&&__ml.log)__ml.log('info','[Loader] Streaming '+__p+'/'+__f+' via local HTTP');" +
      "var __url=__base+'/'+(__p?encodeURIComponent(__p)+'/':'')+encodeURIComponent(__f);" +
      "fetch(__url,__ctrl?{signal:__ctrl.signal}:undefined).then(function(res){if(res.status===404)return {notfound:1};if(!res.ok)throw new Error('HTTP '+res.status);return res.json().then(function(d){return {data:d};});})" +
      ".then(function(out){if(__timer)clearTimeout(__timer);if(__isPack&&__ml&&__ml.log)__ml.log('info','[Loader] '+__p+'/'+__f+(out.notfound?' notfound':' parsed OK ('+(Date.now()-__t0)+'ms)'));a8(out);})" +
      ".catch(function(err){if(__timer)clearTimeout(__timer);if(__ml&&__ml.log)__ml.log('warn','[Loader] HTTP fallback for '+__p+'/'+__f+': '+(err&&err.message||err));__runSync();});" +
      "}else{__runSync();}",
  },
  {
    // hE / hF: add a 650ms one-shot fallback timer so missed CSS transitionend events
    // (e.g. during heavy JSON parse or already-applied classes) never deadlock #fade-all.
    name: 'transitionend-fallback-hE-hF',
    re: /function hE\(a6,a7,a8,a9,ab\)\{var zI=yz;[\s\S]*?function hF\(a6,a7,a8,a9,ab\)\{var zJ=yz;[\s\S]*?\}(?=function hG\(a6\))/g,
    rep:
      "function __mlArmTrans(el,cb){var n=el&&el[0];if(!n)return cb;if(n.__mlTransTimer){clearTimeout(n.__mlTransTimer);n.__mlTransTimer=null;}if(typeof cb!=='function')return cb;var done=false;var run=function(){if(done)return;done=true;if(n.__mlTransTimer){clearTimeout(n.__mlTransTimer);n.__mlTransTimer=null;}return cb.apply(this,arguments);};n.__mlTransTimer=setTimeout(function(){n.__mlTransTimer=null;if(done)return;try{el.off(iE);}catch(_){}run();},650);return run;}" +
      "function hE(a6,a7,a8,a9,ab){var zI=yz;a9=__mlArmTrans(a6,a9);ab=!!hz(ab)&&ab,a6[zI(0x2c3)](iE)[zI(0x772)](a7)['\\x6f\\x6e'](iE,{'\\x64\\x69\\x76':a6,'\\x70\\x72\\x6f\\x70':a8,'\\x66\\x75\\x6e\\x63':a9,'\\x6c\\x6f\\x67':ab},hG);}" +
      "function hF(a6,a7,a8,a9,ab){var zJ=yz;a9=__mlArmTrans(a6,a9);ab=!!hz(ab)&&ab,a6[zJ(0x2c3)](iE)[zJ(0x500)](a7)['\\x6f\\x6e'](iE,{'\\x64\\x69\\x76':a6,'\\x70\\x72\\x6f\\x6f\\x70':a8,'\\x66\\x75\\x6e\\x63':a9,'\\x6c\\x6f\\x67':ab},hG);}"
      .replace("'\\x70\\x72\\x6f\\x6f\\x70'", "'\\x70\\x72\\x6f\\x70'"),
  },
  {
    // mw(): add a 750ms animationend fallback timer, clear #fade-all on error via p9(),
    // log failures via __ML_BRIDGE__.log, and show the failure reason in kB().
    name: 'mw-preload-fallback-and-error',
    re: /,a9\[FR\(0x6dd\)\]\(iF,async function\(\)\{[\s\S]*?kB\(\{'\\x65\\x72\\x72\\x6f\\x72':FU\(0xbe0\)\+ah\+FU\(0x2ce\)\}\);\}\);\}\},\{'\\x6f\\x6e\\x63\\x65':!0x0\}\);/g,
    rep:
      ";var __mwDone=false,__mwTimer=null,__mwRun=async function(){" +
      "if(__mwDone)return;__mwDone=true;if(__mwTimer){clearTimeout(__mwTimer);__mwTimer=null;}" +
      "var FS=FR,ab={'\\x4d\\x42\\x63\\x49\\x67':function(ag,ah){return ag>ah;}};" +
      "const ah=gP('\\x76');" +
      "await tv({'\\x70\\x61\\x74\\x68':FS(0x9c2),'\\x66\\x69\\x6c\\x65':ah+FS(0x2ce)})['\\x74\\x68\\x65\\x6e'](aj=>{" +
      "var FT=FS;if(!aj[FT(0xc56)](FT(0x565)))throw new Error('missing data');" +
      "if(!((vP=aj[FT(0x565)])[FT(0x8af)]&&vP[FT(0x8af)][FT(0x9da)]&&ab[FT(0x795)](vP[FT(0x8af)]['\\x64\\x61\\x74\\x61\\x55\\x52\\x4c'][FT(0xa9f)]('\\x2c')[FT(0xa97)],0x1)))throw new Error('invalid app.json');" +
      "{const ak=h5(vP[FT(0x8af)][FT(0x9da)][FT(0xa9f)]('\\x2c')[0x1]);let aq=JSON['\\x70\\x61\\x72\\x73\\x65'](ak);delete aq[FT(0x508)],delete aq[FT(0xb23)],aq[FT(0xb23)]=pF,gb['\\x76'+aq[FT(0xb23)]]=aq,document[FT(0x4b9)](FT(0x4d0))?.['\\x63\\x6c\\x61\\x73\\x73\\x4c\\x69\\x73\\x74'][FT(0xbbc)](FT(0x85e)),a6&&a6();}" +
      "})['\\x63\\x61\\x74\\x63\\x68'](aj=>{" +
      "var FU=FS;try{p9();}catch(_){}" +
      "try{window.__ML_BRIDGE__&&window.__ML_BRIDGE__.log&&window.__ML_BRIDGE__.log('error','[Loader] mw failed: '+(aj&&aj.message||aj));}catch(_){}" +
      "kB({'\\x65\\x72\\x72\\x6f\\x72':FU(0xbe0)+ah+FU(0x2ce)+(aj&&aj.message?' ('+aj.message+')':'')});" +
      "});};" +
      "__mwTimer=setTimeout(__mwRun,750);a9[FR(0x6dd)](iF,__mwRun,{'\\x6f\\x6e\\x63\\x65':!0x0});",
  },
  {
    // m4(): wait until all queued lY assets actually finish (lW === lY.length + 1)
    // instead of trusting pre-computed lX, and log completion.
    name: 'm4-safe-completion',
    re: /function m4\(\)\{var Fk=yz,a6=\{'\\x76\\x63\\x71\\x48\\x46':function\(a8,a9\)\{return a8<a9;\}\};lW\+\+;var a7=Math\[Fk\(0x1d5\)\]\(lW\/lX\*0x64\);a7=\(a7=a6\[Fk\(0x49a\)\]\(a7,0x5\)\?0x5:a7\)>0x64\?0x64:a7,og\[Fk\(0x940\)\]\(\{'\\x77\\x69\\x64\\x74\\x68':String\(a7\)\+'\\x25'\}\),lW==lX&&\(qE\(\),pY\(\),j7&&gx\('\\x61\\x70\\x70\\x4c\\x6f\\x61\\x64\\x69\\x6e\\x67\\x43\\x6f\\x6d\\x70\\x6c\\x65\\x74\\x65'\)\);\}/g,
    rep:
      "function m4(){var Fk=yz,a6={'\\x76\\x63\\x71\\x48\\x46':function(a8,a9){return a8<a9;}};lW++;" +
      "var __tot=(typeof lY!=='undefined'&&lY&&lY.length?lY.length+1:lX);" +
      "var a7=Math[Fk(0x1d5)](lW/__tot*0x64);a7=(a7=a6[Fk(0x49a)](a7,0x5)?0x5:a7)>0x64?0x64:a7;" +
      "og[Fk(0x940)]({'\\x77\\x69\\x64\\x74\\x68':String(a7)+'\\x25'});" +
      "if(lW==__tot){try{window.__ML_BRIDGE__&&window.__ML_BRIDGE__.log&&window.__ML_BRIDGE__.log('info','[Loader] m4 complete ('+lQ+' chars, '+(lY?lY.length:0)+' assets)');}catch(_){}qE(),pY(),j7&&gx('\\x61\\x70\\x70\\x4c\\x6f\\x61\\x64\\x69\\x6e\\x67\\x43\\x6f\\x6d\\x70\\x6c\\x65\\x74\\x65');}}",
  },
];

// Pure function: returns { ok: true, text } or { ok: false, error }.
function patchEngineSource(raw) {
  let patched = raw;
  for (const p of PATCHES) {
    const matches = patched.match(p.re);
    if (!matches || matches.length !== 1) {
      return {
        ok: false,
        error: `"${p.name}" matched ${matches ? matches.length : 0} time(s) (expected 1)`,
      };
    }
    patched = patched.replace(p.re, p.rep);
  }
  return { ok: true, text: MARKER + '\n' + patched };
}

function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

// srcDir = resources/app/src. Never throws; reports through logger.
function ensurePcEnginePatched(srcDir, logger) {
  const scriptPath = path.join(srcDir, 'js', 'script.min.js');
  if (!fs.existsSync(scriptPath)) return 'missing';

  try {
    const current = fs.readFileSync(scriptPath, 'utf8');
    if (current.startsWith(MARKER)) return 'current';

    // The first launch keeps the vanilla script as .orig; later marker upgrades
    // always re-patch from that copy, never from an already patched script.
    const origPath = scriptPath + '.orig';
    let raw;
    if (fs.existsSync(origPath)) {
      raw = fs.readFileSync(origPath, 'utf8');
    } else {
      if (current.startsWith(MARKER_PREFIX)) {
        logger.warn('[EnginePatch] script.min.js is patched but script.min.js.orig is missing; leaving it as is.');
        return 'no-orig';
      }
      raw = current;
      fs.writeFileSync(origPath, raw, 'utf8');
    }

    const result = patchEngineSource(raw);
    if (!result.ok) {
      logger.warn(`[EnginePatch] Skipping script.min.js patch: ${result.error}.`);
      if (current !== raw) {
        // An older patch version is on disk: fall back to vanilla rather than run it.
        writeAtomic(scriptPath, raw);
        logger.warn('[EnginePatch] Restored the vanilla script.min.js from .orig.');
      }
      return 'skipped';
    }

    writeAtomic(scriptPath, result.text);
    logger.info('[EnginePatch] Patched script.min.js for >20 icons and configurable nbpolo.');
    return 'patched';
  } catch (err) {
    logger.error(`[EnginePatch] Failed to patch script.min.js: ${err.message}`);
    return 'error';
  }
}

module.exports = { MARKER, PATCHES, patchEngineSource, ensurePcEnginePatched };
