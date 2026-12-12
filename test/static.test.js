import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveStaticPath } from '../src/static.js';

const rootDir = path.resolve('public');

test('accepts /', () => {
  assert.equal(
    resolveStaticPath(rootDir, '/'),
    path.join(rootDir, 'index.html'),
  );
});

test('accepts /app.js', () => {
  assert.equal(
    resolveStaticPath(rootDir, '/app.js'),
    path.join(rootDir, 'app.js'),
  );
});

test('ignores query string', () => {
  assert.equal(
    resolveStaticPath(rootDir, '/app.js?v=1'),
    path.join(rootDir, 'app.js'),
  );
  assert.equal(
    resolveStaticPath(rootDir, '/?v=1'),
    path.join(rootDir, 'index.html'),
  );
});

test('rejects .. segments', () => {
  assert.equal(resolveStaticPath(rootDir, '/../etc/passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '/subdir/../../etc/passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '/..'), null);
});

test('rejects encoded %2e%2e', () => {
  assert.equal(resolveStaticPath(rootDir, '/%2e%2e/etc/passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '/%2E%2E/etc/passwd'), null);
  assert.equal(
    resolveStaticPath(rootDir, '/subdir/%2e%2e/%2e%2e/etc/passwd'),
    null,
  );
});

test('rejects backslashes', () => {
  assert.equal(resolveStaticPath(rootDir, '/..\\etc\\passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '\\etc\\passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '/subdir\\app.js'), null);
});

test('rejects null bytes', () => {
  assert.equal(resolveStaticPath(rootDir, '/app.js%00'), null);
  assert.equal(resolveStaticPath(rootDir, '/%00'), null);
  assert.equal(resolveStaticPath(rootDir, '/app.js\0.png'), null);
});

test('rejects absolute paths', () => {
  assert.equal(resolveStaticPath(rootDir, '//etc/passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '///etc/passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '\\\\server\\share\\file'), null);
});

test('rejects Windows drive letters', () => {
  assert.equal(resolveStaticPath(rootDir, 'C:/Windows/win.ini'), null);
  assert.equal(resolveStaticPath(rootDir, 'C:\\Windows\\win.ini'), null);
  assert.equal(resolveStaticPath(rootDir, '/C:/Windows/win.ini'), null);
});

test('rejects malformed percent-encoding', () => {
  assert.equal(resolveStaticPath(rootDir, '/%E0%A4%A'), null);
  assert.equal(resolveStaticPath(rootDir, '/%zz'), null);
  assert.equal(resolveStaticPath(rootDir, '/%'), null);
  assert.equal(resolveStaticPath(rootDir, '/app%2'), null);
});

test('rejects encoded slash traversal', () => {
  assert.equal(resolveStaticPath(rootDir, '/%2e%2e%2fetc/passwd'), null);
  assert.equal(resolveStaticPath(rootDir, '/..%2fetc/passwd'), null);
});

test('rejects dotfiles', () => {
  assert.equal(resolveStaticPath(rootDir, '/.env'), null);
  assert.equal(resolveStaticPath(rootDir, '/sub/.git/config'), null);
});
