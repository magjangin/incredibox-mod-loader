'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const Module = require('module');
const { pathToFileURL } = require('url');
const electron = require('electron');
const { app, BrowserWindow, ipcMain, screen, shell } = electron;
const { ensurePcEnginePatched } = require('./engine-patch');

const LOADER_VERSION = '0.4.3';

const DEFAULT_CONFIG = {
  startWindowed: true,
  rememberWindowBounds: true,
  enableDevTools: true,
  showBadge: true,
  windowBounds: null,
};

// Preserve original console methods before obfuscated elec-index.js overwrites them.
const rawConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};

function getGameRoot() {
  return path.dirname(app.getPath('exe'));
}

function getModsDir() {
  return path.join(getGameRoot(), 'Mods');
}

function getApkModsDir() {
  return path.join(getGameRoot(), 'ApkMods');
}

function createLogger() {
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

const logger = createLogger();

function getConfigPath() {
  return path.join(getModsDir(), 'modloader-config.json');
}

function loadConfig() {
  const cfgPath = getConfigPath();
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

let loaderConfig = loadConfig();

function saveConfig() {
  try {
    const modsDir = getModsDir();
    fs.mkdirSync(modsDir, { recursive: true });
    fs.writeFileSync(getConfigPath(), JSON.stringify(loaderConfig, null, 2), 'utf8');
  } catch (err) {
    logger.warn(`Failed to save modloader-config.json: ${err.message}`);
  }
}

function isBoundsVisible(bounds) {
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

function readInstalledPcPacks() {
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

function discoverMods() {
  const modsDir = getModsDir();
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

function discoverApkMods() {
  const apkModsDir = getApkModsDir();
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

const loadedMods = discoverMods();
const apkMods = discoverApkMods();
logger.info(
  `Incredibox ModLoader v${LOADER_VERSION} starting. Found ${loadedMods.length} JS mod(s), ${apkMods.length} APK mod(s).`
);

for (const mod of loadedMods) {
  if (!mod.main) continue;
  const mainPath = path.join(mod.dir, mod.main);
  if (!fs.existsSync(mainPath)) {
    logger.warn(`[${mod.id}] Missing main script: ${mainPath}`);
    continue;
  }
  try {
    const modExports = require(mainPath);
    if (typeof modExports === 'function') {
      modExports({ app, BrowserWindow, ipcMain, logger, mod, loaderVersion: LOADER_VERSION });
    }
    logger.info(`[${mod.id}] Loaded main script.`);
  } catch (err) {
    logger.error(`[${mod.id}] Main script error: ${err.stack || err.message}`);
  }
}

function buildRendererPayload() {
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

// ---------------------------------------------------------------------------
// APK mods run in their own BrowserWindow with a persistent session partition.
//
// Why: APK engines and the PC game both store mixes in localStorage under
// "mix-<link>". Sharing the file:// origin let the PC game's deleteOldLocalMixes()
// (deletes any mix whose link mixes digits+letters) wipe APK mixes, and the APK
// engine overwrote the PC "user-lang". A separate partition = separate storage.
// ---------------------------------------------------------------------------
const PC_SRC_DIR = path.resolve(__dirname, '../src');
const PC_INDEX_URL = pathToFileURL(path.join(PC_SRC_DIR, 'index.html')).href;
const PC_APP_BASE_URL = pathToFileURL(path.join(PC_SRC_DIR, 'app.html')).href;
const PC_SRC_BASE_URL = pathToFileURL(PC_SRC_DIR).href.replace(/\/?$/, '/');
const MODLOADER_PRELOAD_PATH = path.join(__dirname, 'preload.js');
const BACKUP_INTERVAL_MS = 30 * 1000;

const apkWindows = new Map(); // apkMod.id -> BrowserWindow
let pcWindow = null;

function publicApkMods() {
  return apkMods.map(({ id, name, versionId, characters, nbpolo, entryUrl }) => ({
    id,
    name,
    versionId,
    characters,
    nbpolo,
    entryUrl,
  }));
}

function findApkModForUrl(url) {
  return (
    apkMods.find((m) => m.versionId && url.includes(`app.html?v=${m.versionId}`)) ||
    apkMods.find((m) => url.startsWith(m.wwwBaseUrl))
  );
}

function partitionFor(apkMod) {
  const safe = apkMod.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const hash = crypto.createHash('sha1').update(apkMod.id).digest('hex').slice(0, 8);
  return `persist:apkmod-${safe}-${hash}`;
}

function apkWebPreferences(parent, apkMod) {
  let prefs = {};
  try {
    if (typeof parent.webContents.getLastWebPreferences === 'function') {
      prefs = parent.webContents.getLastWebPreferences() || {};
    }
  } catch (_) {
    prefs = {};
  }
  const fallbackPreload = path.join(PC_SRC_DIR, 'elec-preload.js');
  const webPreferences = {
    // Same preload as the PC game: APK engines call _electron.machine.machineIdSync() on desktop.
    preload: prefs.preload || (fs.existsSync(fallbackPreload) ? fallbackPreload : undefined),
    contextIsolation: prefs.contextIsolation !== false,
    nodeIntegration: false,
    devTools: loaderConfig.enableDevTools !== false,
    partition: partitionFor(apkMod),
  };
  if (typeof prefs.sandbox === 'boolean') webPreferences.sandbox = prefs.sandbox;
  if (typeof prefs.webSecurity === 'boolean') webPreferences.webSecurity = prefs.webSecurity;
  if (!webPreferences.preload) delete webPreferences.preload;
  return webPreferences;
}

// Restore files: <ApkMods>/<mod>/restore/*.json = { "key": "...", "value": "..." }
// Written into the mod's localStorage only if the key is missing, then moved to restore/done/.
async function applyPendingRestores(apkMod, wc) {
  const dir = path.join(apkMod.dir, 'restore');
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json'))) {
    const filePath = path.join(dir, file);
    try {
      const { key, value } = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (typeof key !== 'string' || typeof value !== 'string') {
        throw new Error('restore file must be {"key": string, "value": string}');
      }
      const result = await wc.executeJavaScript(
        `(() => { const k = ${JSON.stringify(key)};
          if (localStorage.getItem(k) !== null) return 'exists';
          localStorage.setItem(k, ${JSON.stringify(value)}); return 'restored'; })()`
      );
      const doneDir = path.join(dir, 'done');
      fs.mkdirSync(doneDir, { recursive: true });
      fs.renameSync(filePath, path.join(doneDir, file));
      logger.info(`[${apkMod.id}] Restore ${key}: ${result}.`);
    } catch (err) {
      logger.error(`[${apkMod.id}] Restore ${file} failed: ${err.message}`);
    }
  }
}

// Mirrors every mix-/fav- entry to <ApkMods>/<mod>/saves/:
//   backup-latest.json   exact current set (previous version kept as backup-previous.json)
//   backup-archive.json  union of everything ever seen (entries are never removed)
async function backupApkSaves(apkMod, wc) {
  if (!wc || wc.isDestroyed()) return;
  try {
    const json = await wc.executeJavaScript(
      `(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i); if (/^(mix|fav)-/.test(k)) o[k] = localStorage.getItem(k); }
        return JSON.stringify(o); })()`
    );
    const items = JSON.parse(json);
    const dir = path.join(apkMod.dir, 'saves');
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date().toISOString();

    const archivePath = path.join(dir, 'backup-archive.json');
    let archive = { mod: apkMod.name, items: {} };
    if (fs.existsSync(archivePath)) archive = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
    let archiveChanged = false;
    for (const [k, v] of Object.entries(items)) {
      if (archive.items[k] !== v) {
        archive.items[k] = v;
        archiveChanged = true;
      }
    }
    if (archiveChanged) {
      archive.updatedAt = now;
      fs.writeFileSync(archivePath, JSON.stringify(archive, null, 1), 'utf8');
    }

    const latestPath = path.join(dir, 'backup-latest.json');
    if (fs.existsSync(latestPath)) {
      const prev = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
      if (JSON.stringify(prev.items) === JSON.stringify(items)) return;
      fs.copyFileSync(latestPath, path.join(dir, 'backup-previous.json'));
    }
    fs.writeFileSync(latestPath, JSON.stringify({ mod: apkMod.name, savedAt: now, items }, null, 1), 'utf8');
    logger.info(`[${apkMod.id}] Saves backed up (${Object.keys(items).length} mix/fav).`);
  } catch (err) {
    logger.warn(`[${apkMod.id}] Save backup failed: ${err.message}`);
  }
}

// The PC game fades #fade-all to black and shows #lock-all (input lock) right before it
// navigates to app.html?v=<id>. When that navigation opens an APK window instead, the PC
// page is left black and locked, so it is reloaded (same URL, back to its home screen)
// before it is shown again.
function showPcWindow() {
  if (apkWindows.size > 0) return;
  if (pcWindow && !pcWindow.isDestroyed()) {
    if (pcWindow.__reloadOnReturn) {
      pcWindow.__reloadOnReturn = false;
      logger.info(`Reloading PC window after APK mod (${pcWindow.webContents.getURL()}).`);
      pcWindow.webContents.reload();
    }
    pcWindow.show();
    pcWindow.focus();
  }
}

function openApkWindow(apkMod, fromWin) {
  const existing = apkWindows.get(apkMod.id);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    return existing;
  }

  const parent = pcWindow && !pcWindow.isDestroyed() ? pcWindow : fromWin;
  const win = new BrowserWindow({
    ...parent.getBounds(),
    show: false,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    title: `Incredibox - ${apkMod.name}`,
    webPreferences: apkWebPreferences(parent, apkMod),
  });
  win.__apkModId = apkMod.id;
  apkWindows.set(apkMod.id, win);
  logger.info(`[${apkMod.id}] Opening APK mod window (partition ${partitionFor(apkMod)}).`);

  let shown = false;
  const reveal = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    if (parent.isFullScreen()) win.setFullScreen(true);
    else if (parent.isMaximized()) win.maximize();
    win.show();
    win.focus();
    if (parent !== win && !parent.isDestroyed()) parent.hide();
  };
  win.once('ready-to-show', reveal);
  setTimeout(reveal, 4000);

  const timer = setInterval(() => backupApkSaves(apkMod, win.webContents), BACKUP_INTERVAL_MS);
  let backedUpOnClose = false;
  win.on('close', (event) => {
    if (backedUpOnClose) return;
    event.preventDefault();
    backedUpOnClose = true;
    backupApkSaves(apkMod, win.webContents).finally(() => {
      if (!win.isDestroyed()) win.destroy();
    });
  });
  win.on('closed', () => {
    clearInterval(timer);
    apkWindows.delete(apkMod.id);
    showPcWindow();
  });

  win.loadURL(apkMod.entryUrl);
  return win;
}

function registerModLoaderIpc() {
  if (!ipcMain || typeof ipcMain.handle !== 'function') return;

  ipcMain.handle('ml:get-config', () => ({ ...loaderConfig }));

  ipcMain.handle('ml:update-config', (_event, patch) => {
    if (patch && typeof patch === 'object') {
      const allowed = ['startWindowed', 'rememberWindowBounds', 'enableDevTools', 'showBadge'];
      for (const key of allowed) {
        if (typeof patch[key] === 'boolean') loaderConfig[key] = patch[key];
      }
      saveConfig();
    }
    return { ...loaderConfig };
  });

  ipcMain.handle('ml:toggle-fullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return next;
  });

  ipcMain.handle('ml:reload-page', (event) => {
    if (event.sender && !event.sender.isDestroyed()) {
      event.sender.reload();
      return true;
    }
    return false;
  });

  ipcMain.handle('ml:toggle-devtools', (event) => {
    const wc = event.sender;
    if (!wc || wc.isDestroyed()) return false;
    if (wc.isDevToolsOpened()) {
      wc.closeDevTools();
      return false;
    }
    wc.openDevTools({ mode: 'detach' });
    return true;
  });

  ipcMain.handle('ml:open-path', async (_event, kind) => {
    if (!shell || typeof shell.openPath !== 'function') return '';
    let target = '';
    if (kind === 'mods') target = getModsDir();
    else if (kind === 'apkmods') target = getApkModsDir();
    else if (kind === 'log') target = path.join(getModsDir(), 'modloader.log');
    else if (kind === 'incredimods') target = path.join(app.getPath('userData'), 'incredimods');
    if (!target) return '';
    try {
      if (kind !== 'log') fs.mkdirSync(target, { recursive: true });
      return await shell.openPath(target);
    } catch (err) {
      logger.warn(`Failed to open path (${kind}): ${err.message}`);
      return err.message;
    }
  });

  ipcMain.handle('ml:get-pc-packs', () => readInstalledPcPacks());

  if (typeof ipcMain.on === 'function') {
    ipcMain.on('ml:get-pack-base-url', (event) => {
      event.returnValue = packServerBaseUrl;
    });
    ipcMain.on('ml:log', (_event, level, msg) => {
      const text = String(msg == null ? '' : msg).slice(0, 500);
      if (level === 'error') logger.error(text);
      else if (level === 'warn') logger.warn(text);
      else logger.info(text);
    });
  }
}

let packServer = null;
let packServerBaseUrl = '';
const packServerToken = crypto.randomBytes(16).toString('hex');

function startPackServer() {
  if (packServer) return;
  try {
    packServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      try {
        const rawPath = String(req.url || '/').split(/[?#]/)[0];
        if (!rawPath.startsWith('/userfile/')) {
          res.writeHead(404);
          res.end();
          return;
        }
        const rawSegs = rawPath.slice('/userfile/'.length).split('/');
        if (rawSegs.length < 2 || rawSegs[0] !== packServerToken) {
          res.writeHead(403);
          res.end();
          return;
        }
        const decoded = [];
        for (const seg of rawSegs.slice(1)) {
          const val = decodeURIComponent(seg);
          if (val === '..' || val.includes('..')) {
            res.writeHead(403);
            res.end();
            return;
          }
          decoded.push(val);
        }

        let subdir = '';
        let file = '';
        if (decoded.length === 1) {
          file = decoded[0];
        } else if (decoded.length === 2) {
          subdir = decoded[0];
          file = decoded[1];
        } else {
          res.writeHead(403);
          res.end();
          return;
        }

        if (!file || file.includes('/') || file.includes('\\')) {
          res.writeHead(403);
          res.end();
          return;
        }
        const ext = path.extname(file).toLowerCase();
        if (ext !== '.json' && ext !== '.txt') {
          res.writeHead(403);
          res.end();
          return;
        }

        const userDataDir = path.resolve(app.getPath('userData'));
        const normRoot = (userDataDir.endsWith(path.sep) ? userDataDir : userDataDir + path.sep).toLowerCase();
        const target = path.resolve(userDataDir, subdir, file);
        if (!target.toLowerCase().startsWith(normRoot)) {
          res.writeHead(403);
          res.end();
          return;
        }

        if (!fs.existsSync(target)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const stat = fs.statSync(target);
        if (stat.isDirectory()) {
          res.writeHead(404);
          res.end();
          return;
        }

        const isPack = subdir === 'incredimods' && /^\d+\.json$/i.test(file);
        if (isPack) {
          logger.info(`[PackHTTP] Serving ${subdir}/${file} (${(stat.size / 1048576).toFixed(2)} MB)`);
        }

        res.writeHead(200, {
          'Content-Type': ext === '.json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
          'Content-Length': String(stat.size),
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }

        const stream = fs.createReadStream(target);
        stream.on('error', (err) => {
          logger.error(`[PackHTTP] Stream error for ${subdir}/${file}: ${err.message}`);
          if (!res.headersSent) res.writeHead(500);
          res.destroy();
        });
        if (isPack) {
          res.on('finish', () => {
            logger.info(`[PackHTTP] Finished sending ${subdir}/${file}`);
          });
        }
        res.on('close', () => {
          if (!res.writableEnded && !stream.destroyed) {
            if (isPack) logger.warn(`[PackHTTP] Client closed early for ${subdir}/${file}`);
            stream.destroy();
          }
        });
        stream.pipe(res);
      } catch (err) {
        logger.error(`[PackHTTP] Request failed (${req.url}): ${err.message}`);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }
    });

    packServer.on('error', (err) => {
      logger.error(`[PackHTTP] Server error: ${err.message}`);
      packServerBaseUrl = '';
    });

    packServer.listen(0, '127.0.0.1', () => {
      const addr = packServer.address();
      if (addr && typeof addr.port === 'number') {
        packServerBaseUrl = `http://127.0.0.1:${addr.port}/userfile/${packServerToken}`;
        logger.info(`[PackHTTP] Listening on http://127.0.0.1:${addr.port}`);
      }
    });
    if (typeof packServer.unref === 'function') packServer.unref();
  } catch (err) {
    logger.error(`[PackHTTP] Failed to start server: ${err.message}`);
    packServerBaseUrl = '';
  }
}

function attachWindowBoundsPersistence(win) {
  let saveTimer = null;
  const persist = () => {
    if (!loaderConfig.rememberWindowBounds) return;
    if (win.isDestroyed() || win.__apkModId) return;
    if (win.isFullScreen() || win.isMinimized()) return;
    const maximized = win.isMaximized();
    const bounds = maximized && typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : win.getBounds();
    if (!bounds || bounds.width < 640 || bounds.height < 480) return;
    loaderConfig.windowBounds = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized,
    };
    saveConfig();
  };
  const schedule = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 400);
  };
  win.on('resize', schedule);
  win.on('move', schedule);
  win.on('maximize', schedule);
  win.on('unmaximize', schedule);
  win.on('close', () => {
    if (saveTimer) clearTimeout(saveTimer);
    persist();
  });
}

function registerSessionBridgePreload(ses) {
  if (!ses || !fs.existsSync(MODLOADER_PRELOAD_PATH)) return;
  try {
    if (typeof ses.registerPreloadScript === 'function') {
      const existing = typeof ses.getPreloadScripts === 'function' ? ses.getPreloadScripts() : [];
      if (!existing.some((s) => s && s.filePath === MODLOADER_PRELOAD_PATH)) {
        ses.registerPreloadScript({ type: 'frame', filePath: MODLOADER_PRELOAD_PATH });
      }
    } else if (typeof ses.setPreloads === 'function') {
      const existing = typeof ses.getPreloads === 'function' ? ses.getPreloads() : [];
      if (!existing.includes(MODLOADER_PRELOAD_PATH)) {
        ses.setPreloads([...existing, MODLOADER_PRELOAD_PATH]);
      }
    }
  } catch (err) {
    logger.warn(`Failed to register bridge preload on session: ${err.message}`);
  }
}

function attachWindowHooks(win) {
  const wc = win.webContents;
  const pcIndexUrl = PC_INDEX_URL;

  registerSessionBridgePreload(wc.session);

  // Constructor emits browser-window-created before __apkModId is set, so decide on the next tick.
  setImmediate(() => {
    if (!pcWindow && !win.__apkModId) {
      pcWindow = win;
      attachWindowBoundsPersistence(win);
    }
  });

  wc.on('console-message', (event, level, message, line, sourceId) => {
    // Support both Electron <=34 (event, level, message, line, sourceId) and >=35 ({ level, message, ... }).
    let lvl = level;
    let msg = message;
    let srcLine = line;
    let srcId = sourceId;
    if (event && typeof event === 'object' && typeof event.message === 'string') {
      lvl = event.level === 'error' ? 3 : event.level === 'warning' ? 2 : 0;
      msg = event.message;
      srcLine = event.lineNumber;
      srcId = event.sourceId;
    }
    if (lvl >= 2) {
      const tag = lvl >= 3 ? 'error' : 'warn';
      const src = srcId ? ` (${srcId}:${srcLine})` : '';
      logger[tag](`[Renderer] ${msg}${src}`);
    }
  });

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logger.error(`[Renderer] did-fail-load (${errorCode}): ${errorDescription} — ${validatedURL}`);
  });

  wc.on('render-process-gone', (_event, details) => {
    logger.error(`[Renderer] render-process-gone: reason=${details.reason}, exitCode=${details.exitCode}`);
  });

  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const keyUpper = (input.key || '').toUpperCase();

    // F11 or Alt+Enter: toggle fullscreen <-> windowed
    const isF11 = input.key === 'F11';
    const isAltEnter = input.alt && !input.control && !input.shift && input.key === 'Enter';
    if (isF11 || isAltEnter) {
      if (!win.isDestroyed()) {
        win.setFullScreen(!win.isFullScreen());
      }
      event.preventDefault();
      return;
    }

    // F5 or Ctrl+R: reload current page (quick recovery from stuck loads)
    const isF5 = input.key === 'F5';
    const isCtrlR = input.control && !input.alt && !input.shift && keyUpper === 'R';
    if (isF5 || isCtrlR) {
      wc.reload();
      event.preventDefault();
      return;
    }

    // F12 or Ctrl+Shift+I: toggle DevTools
    const isF12 = input.key === 'F12';
    const isCtrlShiftI = input.control && input.shift && keyUpper === 'I';
    if (isF12 || isCtrlShiftI) {
      if (wc.isDevToolsOpened()) {
        wc.closeDevTools();
      } else {
        wc.openDevTools({ mode: 'detach' });
      }
      event.preventDefault();
    }
  });

  wc.on('will-navigate', (event, url) => {
    const target = findApkModForUrl(url);
    if (target) {
      if (win.__apkModId === target.id) return; // navigation inside this APK mod's own pages
      event.preventDefault();
      logger.info(`Opening APK mod "${target.name}" for ${url}`);
      if (!win.__apkModId) win.__reloadOnReturn = true; // PC page is faded out (see showPcWindow)
      openApkWindow(target, win);
      if (win.__apkModId) win.close(); // switching from one APK mod to another
      return;
    }
    if (win.__apkModId && url.startsWith(PC_SRC_BASE_URL)) {
      // "Back to PC Incredibox" from an APK window: close it, the PC window comes back.
      event.preventDefault();
      win.close();
    }
  });

  wc.on('dom-ready', async () => {
    try {
      const currentUrl = wc.getURL();
      const target = findApkModForUrl(currentUrl);
      if (target && win.__apkModId !== target.id) {
        // Navigation that bypassed will-navigate (e.g. main-process loadURL).
        logger.info(`Opening APK mod "${target.name}" (dom-ready) for ${currentUrl}`);
        openApkWindow(target, win);
        if (win.__apkModId) win.close();
        else wc.loadURL(PC_INDEX_URL);
        return;
      }
      const apkMod = win.__apkModId ? apkMods.find((m) => m.id === win.__apkModId) : null;
      if (apkMod) {
        await applyPendingRestores(apkMod, wc);
        await backupApkSaves(apkMod, wc);
      }
      const isApkMode = Boolean(apkMod);
      const rendererBootstrapPath = path.join(__dirname, 'renderer.js');
      const bootstrapCode = fs.readFileSync(rendererBootstrapPath, 'utf8');
      const modsPayload = buildRendererPayload();

      await wc.executeJavaScript(
        `(() => {
          window.__INCREDIBOX_MODLOADER_INIT__ = ${JSON.stringify({
            version: LOADER_VERSION,
            mods: modsPayload,
            apkMods: publicApkMods(),
            pcPacks: readInstalledPcPacks(),
            config: {
              startWindowed: loaderConfig.startWindowed !== false,
              showBadge: loaderConfig.showBadge !== false,
            },
            isApkMode,
            pcIndexUrl,
            pcAppBaseUrl: PC_APP_BASE_URL,
          })};
          ${bootstrapCode}
        })();`
      );
      logger.info(`Injected ModLoader into renderer (${currentUrl}).`);
    } catch (err) {
      logger.error(`Renderer injection failed: ${err.stack || err.message}`);
    }
  });
}

registerModLoaderIpc();
startPackServer();

if (app && typeof app.on === 'function') {
  app.on('will-quit', () => {
    if (packServer) {
      try {
        packServer.close();
      } catch (_) {
        // Ignore close errors on quit
      }
      packServer = null;
    }
  });
}

app.on('browser-window-created', (_event, win) => {
  logger.info('BrowserWindow created, attaching ModLoader hooks.');
  attachWindowHooks(win);
});

// Ensure Incredibox's Steam library check (PORTABLE_EXECUTABLE_DIR + --arg=arp) passes when launched directly
if (!process.env.PORTABLE_EXECUTABLE_DIR) {
  process.env.PORTABLE_EXECUTABLE_DIR = path.dirname(getGameRoot());
}
if (!app.commandLine.hasSwitch('arg')) {
  app.commandLine.appendSwitch('arg', 'arp');
}

// Unlock >20 icons / configurable nbpolo in the PC engine before it loads (see engine-patch.js).
ensurePcEnginePatched(PC_SRC_DIR, logger);

// Patch BrowserWindow options when elec-index.js creates the main PC window:
//  - startWindowed: override hardcoded `fullscreen: true` so the game starts windowed
//  - rememberWindowBounds: restore previous window size/position/maximized state
//  - enableDevTools: override hardcoded `devTools: false` so F12 / Ctrl+Shift+I works
//  - preload: wrap elec-preload.js with modloader/preload.js to expose __ML_BRIDGE__
class PatchedBrowserWindow extends BrowserWindow {
  constructor(options) {
    const opts = options ? { ...options } : {};
    let shouldMaximize = false;
    if (loaderConfig.startWindowed !== false && opts.fullscreen === true) {
      opts.fullscreen = false;
      opts.resizable = true;
      logger.info('Overriding fullscreen:true -> windowed start (startWindowed=true).');
    }
    if (loaderConfig.rememberWindowBounds !== false && isBoundsVisible(loaderConfig.windowBounds)) {
      const b = loaderConfig.windowBounds;
      opts.width = b.width;
      opts.height = b.height;
      if (typeof b.x === 'number' && typeof b.y === 'number') {
        opts.x = b.x;
        opts.y = b.y;
      }
      shouldMaximize = Boolean(b.maximized);
    }
    if (opts.webPreferences && typeof opts.webPreferences === 'object') {
      opts.webPreferences = { ...opts.webPreferences };
      if (loaderConfig.enableDevTools !== false) {
        opts.webPreferences.devTools = true;
      }
    }
    super(opts);
    if (shouldMaximize && loaderConfig.startWindowed !== false) {
      this.once('ready-to-show', () => {
        if (!this.isDestroyed()) this.maximize();
      });
    }
  }
}

// Hand off execution to the original Incredibox main script with patched electron.BrowserWindow
const origModuleLoad = Module._load;
const patchedElectron = Object.create(electron, {
  BrowserWindow: { value: PatchedBrowserWindow, enumerable: true, configurable: true },
});
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return patchedElectron;
  return origModuleLoad.apply(this, arguments);
};
try {
  require('../src/elec-index.js');
} finally {
  Module._load = origModuleLoad;
}
