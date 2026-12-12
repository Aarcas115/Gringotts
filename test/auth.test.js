import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  createLoginLimiter,
  createSessionStore,
  hashPassword,
  loadAuthRecord,
  saveAuthRecord,
  verifyPassword,
} from '../src/auth.js';

test('hash and verify round trip', async () => {
  const record = await hashPassword('correct horse battery staple');
  assert.match(record.salt, /^[0-9a-f]{32}$/);
  assert.match(record.hash, /^[0-9a-f]{128}$/);
  assert.deepEqual(record.params, { N: 16384, r: 8, p: 1, keylen: 64 });
  assert.equal(
    await verifyPassword('correct horse battery staple', record),
    true,
  );
});

test('wrong password fails', async () => {
  const record = await hashPassword('right password');
  assert.equal(await verifyPassword('wrong password', record), false);
});

test('tampered hash fails', async () => {
  const record = await hashPassword('some password');
  const tamperedHash =
    (record.hash[0] === '0' ? '1' : '0') + record.hash.slice(1);
  const tampered = { ...record, hash: tamperedHash };
  assert.equal(await verifyPassword('some password', tampered), false);
});

test('malformed record returns false', async () => {
  assert.equal(await verifyPassword('password', null), false);
  assert.equal(await verifyPassword('password', undefined), false);
  assert.equal(await verifyPassword('password', {}), false);
  assert.equal(
    await verifyPassword('password', {
      salt: 'zz',
      hash: 'zz',
      params: {},
    }),
    false,
  );
  assert.equal(
    await verifyPassword('password', {
      salt: '00',
      hash: '00',
      params: { N: 16384, r: 8, p: 1, keylen: 64 },
    }),
    false,
  );
});

test('non-string password returns false', async () => {
  const record = await hashPassword('some password');
  assert.equal(await verifyPassword(null, record), false);
  assert.equal(await verifyPassword(undefined, record), false);
  assert.equal(await verifyPassword(123, record), false);
  assert.equal(await verifyPassword({}, record), false);
});

test('session token is 64 hex characters and tokens differ', () => {
  let t = 0;
  const now = () => t;
  const store = createSessionStore({ now, ttlSeconds: 60 });
  const first = store.create();
  const second = store.create();
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.match(second, /^[0-9a-f]{64}$/);
  assert.notEqual(first, second);
  assert.equal(store.isValid(first), true);
  assert.equal(store.isValid(second), true);
  assert.equal(store.size(), 2);
});

test('session valid then expired using fake clock', () => {
  let t = 0;
  const now = () => t;
  const store = createSessionStore({ now, ttlSeconds: 60 });
  const token = store.create();
  assert.equal(store.isValid(token), true);
  t = 61000;
  assert.equal(store.isValid(token), false);
  assert.equal(store.size(), 0);
});

test('session delete invalidates', () => {
  let t = 0;
  const now = () => t;
  const store = createSessionStore({ now, ttlSeconds: 60 });
  const token = store.create();
  assert.equal(store.isValid(token), true);
  store.delete(token);
  assert.equal(store.isValid(token), false);
  assert.equal(store.size(), 0);
});

test('session purgeExpired removes expired ones', () => {
  let t = 0;
  const now = () => t;
  const store = createSessionStore({ now, ttlSeconds: 60 });
  const first = store.create();
  const second = store.create();
  t = 61000;
  const third = store.create();
  store.purgeExpired();
  assert.equal(store.isValid(first), false);
  assert.equal(store.isValid(second), false);
  assert.equal(store.isValid(third), true);
  assert.equal(store.size(), 1);
});

test('non-string session token is invalid', () => {
  let t = 0;
  const now = () => t;
  const store = createSessionStore({ now, ttlSeconds: 60 });
  assert.equal(store.isValid(null), false);
  assert.equal(store.isValid(undefined), false);
  assert.equal(store.isValid(123), false);
  assert.equal(store.isValid({}), false);
});

test('limiter five failures lock', () => {
  let t = 0;
  const now = () => t;
  const limiter = createLoginLimiter({
    now,
    maxFailures: 5,
    windowSeconds: 600,
    lockSeconds: 300,
  });
  assert.deepEqual(limiter.check(), { allowed: true, retryAfterSeconds: 0 });
  for (let i = 0; i < 5; i += 1) limiter.recordFailure();
  const result = limiter.check();
  assert.equal(result.allowed, false);
  assert.ok(result.retryAfterSeconds > 0);
});

test('limiter four failures then success resets counter', () => {
  let t = 0;
  const now = () => t;
  const limiter = createLoginLimiter({
    now,
    maxFailures: 5,
    windowSeconds: 600,
    lockSeconds: 300,
  });
  for (let i = 0; i < 4; i += 1) limiter.recordFailure();
  limiter.recordSuccess();
  for (let i = 0; i < 4; i += 1) limiter.recordFailure();
  assert.equal(limiter.check().allowed, true);
  limiter.recordFailure();
  assert.equal(limiter.check().allowed, false);
});

test('limiter lock expires after lockSeconds using fake clock', () => {
  let t = 0;
  const now = () => t;
  const limiter = createLoginLimiter({
    now,
    maxFailures: 5,
    windowSeconds: 600,
    lockSeconds: 300,
  });
  for (let i = 0; i < 5; i += 1) limiter.recordFailure();
  assert.equal(limiter.check().allowed, false);
  t = 301000;
  assert.deepEqual(limiter.check(), { allowed: true, retryAfterSeconds: 0 });
  for (let i = 0; i < 4; i += 1) limiter.recordFailure();
  assert.equal(limiter.check().allowed, true);
});

test('limiter failures older than window do not count', () => {
  let t = 0;
  const now = () => t;
  const limiter = createLoginLimiter({
    now,
    maxFailures: 5,
    windowSeconds: 600,
    lockSeconds: 300,
  });
  for (let i = 0; i < 4; i += 1) limiter.recordFailure();
  t = 601000;
  limiter.recordFailure();
  assert.equal(limiter.check().allowed, true);
  for (let i = 0; i < 4; i += 1) limiter.recordFailure();
  assert.equal(limiter.check().allowed, false);
});

test('loadAuthRecord returns null for missing file and save/load round-trips', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gringotts-'));
  try {
    assert.equal(loadAuthRecord(dir), null);
    const record = {
      salt: 'aabbcc',
      hash: 'ddeeff',
      params: { N: 16384, r: 8, p: 1, keylen: 64 },
    };
    saveAuthRecord(dir, record);
    assert.deepEqual(loadAuthRecord(dir), record);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('session store rejects missing or invalid ttl', () => {
  assert.throws(() => createSessionStore({}), TypeError);
  assert.throws(() => createSessionStore({ ttlSeconds: 0 }), TypeError);
  assert.throws(() => createSessionStore({ ttlSeconds: NaN }), TypeError);
});

test('limiter rejects missing or invalid settings', () => {
  assert.throws(() => createLoginLimiter({}), TypeError);
  assert.throws(
    () => createLoginLimiter({ maxFailures: 5, windowSeconds: 600 }),
    TypeError,
  );
  assert.throws(
    () =>
      createLoginLimiter({ maxFailures: 0, windowSeconds: 600, lockSeconds: 300 }),
    TypeError,
  );
});

test('loadAuthRecord rejects invalid JSON without leaking content', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gringotts-'));
  try {
    fs.writeFileSync(path.join(dir, 'auth.json'), 'not json {topsecret}');
    assert.throws(
      () => loadAuthRecord(dir),
      (err) => !err.message.includes('topsecret'),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('saveAuthRecord leaves no temporary file behind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gringotts-'));
  try {
    saveAuthRecord(dir, { salt: 'aa', hash: 'bb', params: {} });
    assert.equal(fs.existsSync(path.join(dir, 'auth.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'auth.json.tmp')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
