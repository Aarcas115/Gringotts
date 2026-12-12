import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const params = { N: 16384, r: 8, p: 1, keylen: 64 };
  const derived = await scryptAsync(password, salt, params.keylen, {
    N: params.N,
    r: params.r,
    p: params.p,
  });
  return {
    salt: salt.toString('hex'),
    hash: derived.toString('hex'),
    params,
  };
}

export async function verifyPassword(password, record) {
  try {
    if (typeof password !== 'string') return false;
    if (!record || typeof record !== 'object') return false;
    const { salt, hash, params } = record;
    if (typeof salt !== 'string' || typeof hash !== 'string') return false;
    if (!params || typeof params !== 'object') return false;
    const { N, r, p, keylen } = params;
    if (
      !Number.isInteger(N) ||
      !Number.isInteger(r) ||
      !Number.isInteger(p) ||
      !Number.isInteger(keylen)
    ) {
      return false;
    }
    if (N <= 0 || r <= 0 || p <= 0 || keylen <= 0) return false;
    if (!/^[0-9a-fA-F]+$/.test(salt) || !/^[0-9a-fA-F]+$/.test(hash)) {
      return false;
    }
    const saltBuffer = Buffer.from(salt, 'hex');
    const expected = Buffer.from(hash, 'hex');
    if (saltBuffer.length === 0 || expected.length === 0) return false;
    const derived = await scryptAsync(password, saltBuffer, keylen, { N, r, p });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function createSessionStore({ now = Date.now, ttlSeconds } = {}) {
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    throw new TypeError('ttlSeconds must be a positive number');
  }
  const sessions = new Map();

  function create() {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, now() + ttlSeconds * 1000);
    return token;
  }

  function isValid(token) {
    if (typeof token !== 'string') return false;
    const expiry = sessions.get(token);
    if (expiry === undefined) return false;
    if (now() >= expiry) {
      sessions.delete(token);
      return false;
    }
    return true;
  }

  function deleteToken(token) {
    sessions.delete(token);
  }

  function purgeExpired() {
    const current = now();
    for (const [token, expiry] of sessions) {
      if (current >= expiry) sessions.delete(token);
    }
  }

  function size() {
    return sessions.size;
  }

  return { create, isValid, delete: deleteToken, purgeExpired, size };
}

export function createLoginLimiter({
  now = Date.now,
  maxFailures,
  windowSeconds,
  lockSeconds,
} = {}) {
  for (const value of [maxFailures, windowSeconds, lockSeconds]) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new TypeError('limiter settings must be positive numbers');
    }
  }
  let failures = [];
  let lockedUntil = null;

  function clearExpiredLock(current) {
    if (lockedUntil !== null && current >= lockedUntil) {
      lockedUntil = null;
      failures = [];
    }
  }

  function check() {
    const current = now();
    clearExpiredLock(current);
    if (lockedUntil !== null) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((lockedUntil - current) / 1000),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  function recordFailure() {
    const current = now();
    clearExpiredLock(current);
    const cutoff = current - windowSeconds * 1000;
    failures = failures.filter((timestamp) => timestamp >= cutoff);
    failures.push(current);
    if (failures.length >= maxFailures) {
      lockedUntil = current + lockSeconds * 1000;
    }
  }

  function recordSuccess() {
    failures = [];
    lockedUntil = null;
  }

  return { check, recordFailure, recordSuccess };
}

export function loadAuthRecord(dataDir) {
  const filePath = path.join(dataDir, 'auth.json');
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  let record;
  try {
    record = JSON.parse(content);
  } catch {
    throw new Error('auth.json is not valid JSON');
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('auth.json has an invalid format');
  }
  return record;
}

export function saveAuthRecord(dataDir, record) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const filePath = path.join(dataDir, 'auth.json');
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2) + '\n', {
    mode: 0o600,
  });
  fs.chmodSync(tmpPath, 0o600);
  fs.renameSync(tmpPath, filePath);
}
