'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULT_CONFIG = {
  startWindowed: true,
  rememberWindowBounds: true,
  enableDevTools: true,
  showBadge: true,
  windowBounds: null,
};

function createLogger(getModsDir, rawConsole) {
  const logs = [];
  let logFile = null;

  function write(level, msg) {
    const line = `[${new Date().toISOString()}] [${level}] ${msg}`;
    logs.push(line);
    rawConsole.log(line);
    if (!logFile) {
      // First write of this session: rotate the previous log so the file never grows unbounded.
      try {
        const modsDir = getModsDir();
        fs.mkdirSync(modsDir, { recursive: true });
        logFile = path.join(modsDir, 'modloader.log');
        if (fs.existsSync(logFile)) {
          fs.renameSync(logFile, path.join(modsDir, 'modloader.prev.log'));
        }
      } catch (_) {
        if (!logFile) return;
      }
    }
    try {
      fs.appendFileSync(logFile, line + '\n', 'utf8');
    } catch (_) {
      // Ignore file write errors
    }
  }

  return {
    info: (msg) => write('INFO', msg),
    warn: (msg) => write('WARN', msg),
    error: (msg) => write('ERROR', msg),
    getLogs: () => logs.slice(),
  };
}

function loadConfig(cfgPath, logger) {
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_CONFIG, ...parsed };
      }
    }
  } catch (err) {
    logger.warn(`Failed to parse ${cfgPath}, using defaults: ${err.message}`);
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(modsDir, cfgPath, loaderConfig, logger) {
  try {
    fs.mkdirSync(modsDir, { recursive: true });
    fs.writeFileSync(cfgPath, JSON.stringify(loaderConfig, null, 2), 'utf8');
  } catch (err) {
    logger.warn(`Failed to save modloader-config.json: ${err.message}`);
  }
}

function isBoundsVisible(bounds, screen) {
  if (!bounds || typeof bounds.width !== 'number' || typeof bounds.height !== 'number') return false;
  if (bounds.width < 640 || bounds.height < 480) return false;
  try {
    if (!screen || typeof screen.getAllDisplays !== 'function') return true;
    const displays = screen.getAllDisplays();
    if (!displays || !displays.length) return true;
    const cx = (bounds.x || 0) + bounds.width / 2;
    const cy = (bounds.y || 0) + bounds.height / 2;
    return displays.some((d) => {
      const a = d.workArea || d.bounds;
      return cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height;
    });
  } catch (_) {
    return true;
  }
}

function readInstalledPcPacks(app, apkMods, logger) {
  try {
    const incredimodsDir = path.join(app.getPath('userData'), 'incredimods');
    const localModsPath = path.join(incredimodsDir, 'localmods.json');
    if (!fs.existsSync(localModsPath)) return [];
    const list = JSON.parse(fs.readFileSync(localModsPath, 'utf8'));
    if (!Array.isArray(list)) return [];
    const apkVersionIds = new Set(apkMods.map((m) => String(m.versionId || '')));
    return list.map((item) => ({
      version: String(item.version),
      name: item.name || `Mod ${item.version}`,
      crew: item.crew || '',
      sizeMB: item.size ? Math.round((item.size / (1024 * 1024)) * 10) / 10 : 0,
      isApkRedirect: apkVersionIds.has(String(item.version)),
    }));
  } catch (err) {
    logger.warn(`Failed to read localmods.json: ${err.message}`);
    return [];
  }
}

function discoverMods(modsDir, logger) {
  if (!fs.existsSync(modsDir)) {
    fs.mkdirSync(modsDir, { recursive: true });
    return [];
  }

  const entries = fs.readdirSync(modsDir, { withFileTypes: true });
  const mods = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue;

    const modDir = path.join(modsDir, entry.name);
    const manifestPath = path.join(modDir, 'mod.json');
    if (!fs.existsSync(manifestPath)) continue;

    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (manifest.enabled === false) {
        logger.info(`Skipping disabled mod: ${entry.name}`);
        continue;
      }
      mods.push({
        id: manifest.id || entry.name,
        name: manifest.name || entry.name,
        version: manifest.version || '1.0.0',
        author: manifest.author || 'Unknown',
        description: manifest.description || '',
        dir: modDir,
        main: manifest.main || null,
        renderer: manifest.renderer || null,
        css: manifest.css || null,
      });
    } catch (err) {
      logger.error(`Failed to parse ${manifestPath}: ${err.message}`);
    }
  }

  return mods;
}

function discoverApkMods(apkModsDir, logger) {
  if (!fs.existsSync(apkModsDir)) {
    return [];
  }

  const entries = fs.readdirSync(apkModsDir, { withFileTypes: true });
  const apkMods = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const modDir = path.join(apkModsDir, entry.name);
    const metaPath = path.join(modDir, 'apkmod.json');
    const wwwDir = path.join(modDir, 'www');
    if (!fs.existsSync(metaPath) || !fs.existsSync(wwwDir)) continue;

    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const entryRel = meta.entry || 'app.html?v=1';
      const [entryFile, query] = entryRel.split('?');
      const entryAbs = path.join(wwwDir, entryFile);
      if (!fs.existsSync(entryAbs)) continue;

      const entryUrl = pathToFileURL(entryAbs).href + (query ? `?${query}` : '');
      apkMods.push({
        id: entry.name,
        name: meta.name || entry.name,
        versionId: meta.versionId || null,
        characters: meta.characters || 0,
        nbpolo: meta.nbpolo || 7,
        entryUrl,
        // main-process only (not sent to the renderer)
        dir: modDir,
        wwwBaseUrl: pathToFileURL(wwwDir).href.replace(/\/?$/, '/'),
      });
    } catch (err) {
      logger.error(`Failed to parse ${metaPath}: ${err.message}`);
    }
  }

  return apkMods;
}

function buildRendererPayload(loadedMods, logger) {
  return loadedMods.map((mod) => {
    let rendererCode = null;
    let cssCode = null;

    if (mod.renderer) {
      const rPath = path.join(mod.dir, mod.renderer);
      if (fs.existsSync(rPath)) {
        rendererCode = fs.readFileSync(rPath, 'utf8');
      } else {
        logger.warn(`[${mod.id}] Missing renderer script: ${rPath}`);
      }
    }

    if (mod.css) {
      const cPath = path.join(mod.dir, mod.css);
      if (fs.existsSync(cPath)) {
        cssCode = fs.readFileSync(cPath, 'utf8');
      }
    }

    return {
      id: mod.id,
      name: mod.name,
      version: mod.version,
      author: mod.author,
      description: mod.description,
      rendererCode,
      cssCode,
    };
  });
}

module.exports = {
  DEFAULT_CONFIG,
  createLogger,
  loadConfig,
  saveConfig,
  isBoundsVisible,
  readInstalledPcPacks,
  discoverMods,
  discoverApkMods,
  buildRendererPayload,
};
