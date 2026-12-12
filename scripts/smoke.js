import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { hashPassword, saveAuthRecord } from '../src/auth.js';

const originalLog = console.log;
console.log = () => {};

let failures = 0;
const apps = [];
const tempDirs = [];

function check(name, condition) {
  if (condition) {
    process.stdout.write(`PASS ${name}\n`);
  } else {
    failures += 1;
    process.stdout.write(`FAIL ${name}\n`);
  }
}

function request({ port, method = 'GET', path: requestPath = '/', headers = {}, body, rawPath } = {}) {
  return new Promise((resolve, reject) => {
    const finalPath = rawPath ?? requestPath;
    const finalHeaders = { ...headers };
    let payload;
    if (body !== undefined) {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      const hasContentLength = Object.keys(finalHeaders).some((key) => key.toLowerCase() === 'content-length');
      if (!hasContentLength) {
        finalHeaders['Content-Length'] = Buffer.byteLength(payload);
      }
      const hasContentType = Object.keys(finalHeaders).some((key) => key.toLowerCase() === 'content-type');
      if (!hasContentType) {
        finalHeaders['Content-Type'] = 'application/json';
      }
    }
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: finalPath,
        headers: finalHeaders,
        agent: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

async function newApp({ withPassword }) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gringotts-smoke-'));
  tempDirs.push(dataDir);
  if (withPassword) {
    const record = await hashPassword('smoke-test-password-123');
    saveAuthRecord(dataDir, record);
  }
  const app = createApp({ dataDir, port: 0, failDelayMs: 20 });
  apps.push(app);
  const port = await app.start();
  return { app, port, dataDir };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

try {
  {
    const { port } = await newApp({ withPassword: true });

    let res = await request({ port, method: 'GET', path: '/api/health' });
    let parsed = parseJson(res.body);
    check('health 200 with ok true', res.status === 200 && parsed !== null && parsed.ok === true);

    res = await request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: 'wrong-password' }) });
    check('wrong password 401', res.status === 401);

    res = await request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: 'smoke-test-password-123' }) });
    parsed = parseJson(res.body);
    const token = parsed && typeof parsed.token === 'string' ? parsed.token : '';
    check('correct password 200 with 64-character token', res.status === 200 && token.length === 64);

    res = await request({ port, method: 'GET', path: '/api/me' });
    check('me without token 401', res.status === 401);

    res = await request({ port, method: 'GET', path: '/api/me', headers: { Authorization: `Bearer ${token}` } });
    check('me with token 200', res.status === 200);

    res = await request({ port, method: 'POST', path: '/api/logout', headers: { Authorization: `Bearer ${token}` } });
    check('logout with token 200', res.status === 200);

    res = await request({ port, method: 'GET', path: '/api/me', headers: { Authorization: `Bearer ${token}` } });
    check('me after logout 401', res.status === 401);

    res = await request({ port, method: 'GET', path: '/api/nope', headers: { Authorization: `Bearer ${token}` } });
    check('unknown api path 404', res.status === 404);

    res = await request({ port, method: 'POST', path: '/api/health' });
    check('POST health 405', res.status === 405);

    res = await request({ port, method: 'GET', rawPath: '/../etc/passwd' });
    check('raw traversal path 404 without root:', res.status === 404 && !res.body.includes('root:'));

    res = await request({ port, method: 'GET', path: '/' });
    check('index 200 contains Gringotts', res.status === 200 && res.body.includes('Gringotts'));
  }

  {
    const { port } = await newApp({ withPassword: true });

    let res = await request({ port, method: 'POST', path: '/api/login', body: 'not json' });
    check('login with not json body 400', res.status === 400);

    res = await request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: 123 }) });
    check('login with numeric password 400', res.status === 400);

    res = await request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: '' }) });
    check('login with empty password 400', res.status === 400);

    const bigBody = 'x'.repeat(5000);
    res = await request({
      port,
      method: 'POST',
      path: '/api/login',
      headers: { 'Content-Length': String(Buffer.byteLength(bigBody)) },
      body: bigBody,
    });
    check('login with oversized body 413', res.status === 413);
  }

  {
    const { port } = await newApp({ withPassword: true });

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: 'wrong-password' }) }),
      ),
    );
    const count401 = results.filter((r) => r.status === 401).length;
    const count429 = results.filter((r) => r.status === 429).length;
    check('parallel wrong logins at most 5 return 401', count401 <= 5);
    check('parallel wrong logins at least 5 return 429', count429 >= 5);
    check('parallel wrong logins every response is 401 or 429', results.every((r) => r.status === 401 || r.status === 429));

    const res = await request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: 'smoke-test-password-123' }) });
    check('correct password while locked 429', res.status === 429);
    const retryAfter = Number.parseInt(res.headers['retry-after'] ?? '', 10);
    check('locked response has Retry-After greater than 0', Number.isInteger(retryAfter) && retryAfter > 0);
  }

  {
    const { port } = await newApp({ withPassword: false });
    const res = await request({ port, method: 'POST', path: '/api/login', body: JSON.stringify({ password: 'smoke-test-password-123' }) });
    check('login without password set 503', res.status === 503);
  }
} catch (err) {
  failures += 1;
  process.stdout.write('FAIL unexpected error\n');
  process.stdout.write(`${err && err.message ? err.message : String(err)}\n`);
} finally {
  for (const app of apps) {
    try {
      await app.stop();
    } catch {
      // ignore
    }
  }
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  console.log = originalLog;
  if (failures > 0) {
    process.stdout.write(`${failures} checks failed\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write('All checks passed\n');
  }
}
