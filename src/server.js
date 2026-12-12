import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import {
  createLoginLimiter,
  createSessionStore,
  loadAuthRecord,
  verifyPassword,
} from './auth.js';
import { getBearerToken, readJsonBody, sendJson } from './http-utils.js';
import { serveStatic } from './static.js';

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp({ dataDir = config.dataDir, port = config.port, failDelayMs = config.failDelayMs } = {}) {
  const record = loadAuthRecord(dataDir);
  const hasPassword = record !== null;
  const sessions = createSessionStore({ ttlSeconds: config.sessionSeconds });
  const limiter = createLoginLimiter(config.lockout);
  const purgeTimer = setInterval(() => sessions.purgeExpired(), 60000).unref();

  async function handler(req, res) {
    const pathname = (req.url || '/').split('?')[0];
    res.on('finish', () => {
      const safePathname = pathname.replace(/[^\x20-\x7E]/g, '?').slice(0, 200);
      console.log(`${req.method || ''} ${safePathname} ${res.statusCode}`);
    });
    try {
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        if (pathname === '/api/health') {
          if (req.method !== 'GET') {
            sendJson(res, 405, { error: 'method not allowed' }, { Allow: 'GET' });
            return;
          }
          sendJson(res, 200, { ok: true });
          return;
        }
        if (pathname === '/api/login') {
          if (req.method !== 'POST') {
            sendJson(res, 405, { error: 'method not allowed' }, { Allow: 'POST' });
            return;
          }
          if (record === null) {
            sendJson(res, 503, { error: 'password not set' });
            return;
          }
          const gate = limiter.check();
          if (!gate.allowed) {
            sendJson(res, 429, { error: 'too many attempts' }, { 'Retry-After': String(gate.retryAfterSeconds) });
            return;
          }
          limiter.recordFailure();
          let body;
          try {
            body = await readJsonBody(req, config.maxBodyBytes);
          } catch (err) {
            if (err && err.status === 413) {
              res.on('finish', () => req.destroy());
              sendJson(res, 413, { error: 'payload too large' }, { Connection: 'close' });
              return;
            }
            if (err && err.status === 400) {
              sendJson(res, 400, { error: 'invalid request' });
              return;
            }
            console.error(err?.message ?? 'internal error');
            if (!res.headersSent) {
              sendJson(res, 500, { error: 'internal error' });
            }
            return;
          }
          if (typeof body.password !== 'string' || body.password.length === 0 || body.password.length > 1024) {
            sendJson(res, 400, { error: 'invalid request' });
            return;
          }
          const ok = await verifyPassword(body.password, record);
          if (!ok) {
            await new Promise((resolve) => setTimeout(resolve, failDelayMs));
            sendJson(res, 401, { error: 'invalid credentials' });
            return;
          }
          limiter.recordSuccess();
          const token = sessions.create();
          sendJson(res, 200, { token, expiresInSeconds: config.sessionSeconds });
          return;
        }
        if (pathname === '/api/logout') {
          if (req.method !== 'POST') {
            sendJson(res, 405, { error: 'method not allowed' }, { Allow: 'POST' });
            return;
          }
          const token = getBearerToken(req);
          if (!token || !sessions.isValid(token)) {
            sendJson(res, 401, { error: 'unauthorized' });
            return;
          }
          sessions.delete(token);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (pathname === '/api/me') {
          if (req.method !== 'GET') {
            sendJson(res, 405, { error: 'method not allowed' }, { Allow: 'GET' });
            return;
          }
          const token = getBearerToken(req);
          if (!token || !sessions.isValid(token)) {
            sendJson(res, 401, { error: 'unauthorized' });
            return;
          }
          sendJson(res, 200, { ok: true });
          return;
        }
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      serveStatic(req, res, publicDir);
    } catch (err) {
      console.error(err?.message ?? 'internal error');
      if (!res.headersSent) {
        try {
          sendJson(res, 500, { error: 'internal error' });
        } catch {
          // ignore
        }
      }
    }
  }

  const server = http.createServer(handler);
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;

  function start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const address = server.address();
        resolve(address && typeof address === 'object' ? address.port : port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, config.host);
    });
  }

  function stop() {
    clearInterval(purgeTimer);
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  return { start, stop, hasPassword };
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  let app;
  try {
    app = createApp();
  } catch (err) {
    console.error(`Gringotts: cannot load data/auth.json (${err.code ?? err.message}). Refusing to start.`);
    process.exit(1);
  }
  if (!app.hasPassword) {
    console.log('Gringotts: no password set yet. Run: npm run set-password, then restart.');
  }
  app.start()
    .then((port) => {
      console.log(`Gringotts listening on http://127.0.0.1:${port}`);
    })
    .catch((err) => {
      console.error(`Gringotts: could not start the server (${err.code ?? 'error'})`);
      process.exit(1);
    });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    app.stop().then(() => process.exit(0)).catch(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
