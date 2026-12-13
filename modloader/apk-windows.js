'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BACKUP_INTERVAL_MS = 30 * 1000;

// ---------------------------------------------------------------------------
// APK mods run in their own BrowserWindow with a persistent session partition.
//
// Why: APK engines and the PC game both store mixes in localStorage under
// "mix-<link>". Sharing the file:// origin let the PC game's deleteOldLocalMixes()
// (deletes any mix whose link mixes digits+letters) wipe APK mixes, and the APK
// engine overwrote the PC "user-lang". A separate partition = separate storage.
// ---------------------------------------------------------------------------
function createApkWindowManager({ BrowserWindow, logger, loaderConfig, apkMods, pcSrcDir, getPcWindow }) {
  const apkWindows = new Map(); // apkMod.id -> BrowserWindow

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
    const fallbackPreload = path.join(pcSrcDir, 'elec-preload.js');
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
    const pcWindow = getPcWindow();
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

    const pcWindow = getPcWindow();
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

  return {
    publicApkMods,
    findApkModForUrl,
    applyPendingRestores,
    backupApkSaves,
    showPcWindow,
    openApkWindow,
  };
}

module.exports = { createApkWindowManager };
