'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

function createPackServer({ app, logger }) {
  let packServer = null;
  let packServerBaseUrl = '';
  const packServerToken = crypto.randomBytes(16).toString('hex');

  function start() {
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

  function stop() {
    if (!packServer) return;
    try {
      packServer.close();
    } catch (_) {
      // Ignore close errors on quit
    }
    packServer = null;
  }

  return {
    start,
    stop,
    getBaseUrl: () => packServerBaseUrl,
  };
}

module.exports = { createPackServer };
