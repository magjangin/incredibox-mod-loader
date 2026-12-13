'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');
const { pathToFileURL } = require('url');
const electron = require('electron');
const { app, BrowserWindow, ipcMain, screen, shell } = electron;
const { ensurePcEnginePatched } = require('./engine-patch');
const {
  createLogger,
  loadConfig,
  saveConfig,
  isBoundsVisible,
  readInstalledPcPacks,
  discoverMods,
  discoverApkMods,
  buildRendererPayload,
} = require('./mod-discovery');
const { createApkWindowManager } = require('./apk-windows');
const { createPackServer } = require('./pack-server');

const LOADER_VERSION = '0.4.3';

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

function getConfigPath() {
  return path.join(getModsDir(), 'modloader-config.json');
}

const logger = createLogger(getModsDir, rawConsole);
let loaderConfig = loadConfig(getConfigPath(), logger);

function persistConfig() {
  saveConfig(getModsDir(), getConfigPath(), loaderConfig, logger);
}

const loadedMods = discoverMods(getModsDir(), logger);
const apkMods = discoverApkMods(getApkModsDir(), logger);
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

const PC_SRC_DIR = path.resolve(__dirname, '../src');
const PC_INDEX_URL = pathToFileURL(path.join(PC_SRC_DIR, 'index.html')).href;
const PC_APP_BASE_URL = pathToFileURL(path.join(PC_SRC_DIR, 'app.html')).href;
const PC_SRC_BASE_URL = pathToFileURL(PC_SRC_DIR).href.replace(/\/?$/, '/');
const MODLOADER_PRELOAD_PATH = path.join(__dirname, 'preload.js');

let pcWindow = null;

const apkManager = createApkWindowManager({
  BrowserWindow,
  logger,
  loaderConfig,
  apkMods,
  pcSrcDir: PC_SRC_DIR,
  getPcWindow: () => pcWindow,
});

const packServer = createPackServer({ app, logger });

function registerModLoaderIpc() {
  if (!ipcMain || typeof ipcMain.handle !== 'function') return;

  ipcMain.handle('ml:get-config', () => ({ ...loaderConfig }));

  ipcMain.handle('ml:update-config', (_event, patch) => {
    if (patch && typeof patch === 'object') {
      const allowed = ['startWindowed', 'rememberWindowBounds', 'enableDevTools', 'showBadge'];
      for (const key of allowed) {
        if (typeof patch[key] === 'boolean') loaderConfig[key] = patch[key];
      }
      persistConfig();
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

  ipcMain.handle('ml:get-pc-packs', () => readInstalledPcPacks(app, apkMods, logger));

  if (typeof ipcMain.on === 'function') {
    ipcMain.on('ml:get-pack-base-url', (event) => {
      event.returnValue = packServer.getBaseUrl();
    });
    ipcMain.on('ml:log', (_event, level, msg) => {
      const text = String(msg == null ? '' : msg).slice(0, 500);
      if (level === 'error') logger.error(text);
      else if (level === 'warn') logger.warn(text);
      else logger.info(text);
    });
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
    persistConfig();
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
    const target = apkManager.findApkModForUrl(url);
    if (target) {
      if (win.__apkModId === target.id) return; // navigation inside this APK mod's own pages
      event.preventDefault();
      logger.info(`Opening APK mod "${target.name}" for ${url}`);
      if (!win.__apkModId) win.__reloadOnReturn = true; // PC page is faded out (see showPcWindow)
      apkManager.openApkWindow(target, win);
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
      const target = apkManager.findApkModForUrl(currentUrl);
      if (target && win.__apkModId !== target.id) {
        // Navigation that bypassed will-navigate (e.g. main-process loadURL).
        logger.info(`Opening APK mod "${target.name}" (dom-ready) for ${currentUrl}`);
        apkManager.openApkWindow(target, win);
        if (win.__apkModId) win.close();
        else wc.loadURL(PC_INDEX_URL);
        return;
      }
      const apkMod = win.__apkModId ? apkMods.find((m) => m.id === win.__apkModId) : null;
      if (apkMod) {
        await apkManager.applyPendingRestores(apkMod, wc);
        await apkManager.backupApkSaves(apkMod, wc);
      }
      const isApkMode = Boolean(apkMod);
      const rendererBootstrapPath = path.join(__dirname, 'renderer.js');
      const bootstrapCode = fs.readFileSync(rendererBootstrapPath, 'utf8');
      const modsPayload = buildRendererPayload(loadedMods, logger);

      await wc.executeJavaScript(
        `(() => {
          window.__INCREDIBOX_MODLOADER_INIT__ = ${JSON.stringify({
            version: LOADER_VERSION,
            mods: modsPayload,
            apkMods: apkManager.publicApkMods(),
            pcPacks: readInstalledPcPacks(app, apkMods, logger),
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
packServer.start();

if (app && typeof app.on === 'function') {
  app.on('will-quit', () => {
    packServer.stop();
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
    if (loaderConfig.rememberWindowBounds !== false && isBoundsVisible(loaderConfig.windowBounds, screen)) {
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
