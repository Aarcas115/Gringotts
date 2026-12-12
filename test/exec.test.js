import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { createRunner } from '../src/exec.js';

function makeFakeExecFile({ error = null, stdout = '', stderr = '' } = {}) {
  const calls = [];
  function fakeExecFile(file, args, options, callback) {
    calls.push({ file, args, options });
    callback(error, stdout, stderr);
  }
  return { fakeExecFile, calls };
}

const absoluteCwd = path.resolve('work');

test('fake receives shell false, windowsHide true, maxBuffer and timeout', async () => {
  const { fakeExecFile, calls } = makeFakeExecFile({ stdout: 'ok\n' });
  const runner = createRunner({ execFile: fakeExecFile });
  await runner.run('docker', ['--version'], { cwd: absoluteCwd, timeoutMs: 1234 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'docker');
  assert.deepEqual(calls[0].args, ['--version']);
  assert.equal(calls[0].options.shell, false);
  assert.equal(calls[0].options.windowsHide, true);
  assert.equal(calls[0].options.maxBuffer, 1024 * 1024);
  assert.equal(calls[0].options.timeout, 1234);
  assert.equal(calls[0].options.cwd, absoluteCwd);
});

test('success resolves ok true with code 0', async () => {
  const { fakeExecFile } = makeFakeExecFile({ stdout: 'hello\n', stderr: '' });
  const runner = createRunner({ execFile: fakeExecFile });
  const result = await runner.run('docker', ['--version'], { timeoutMs: 1000 });
  assert.deepEqual(result, {
    ok: true,
    code: 0,
    errorCode: null,
    timedOut: false,
    stdout: 'hello\n',
    stderr: '',
  });
});

test('non-zero exit resolves ok false with numeric code and does not reject', async () => {
  const error = Object.assign(new Error('exit 1'), { code: 1 });
  const { fakeExecFile } = makeFakeExecFile({ error, stdout: '', stderr: 'oops\n' });
  const runner = createRunner({ execFile: fakeExecFile });
  const result = await runner.run('docker', ['inspect', 'x'], { timeoutMs: 1000 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 1);
  assert.equal(result.errorCode, null);
  assert.equal(result.timedOut, false);
  assert.equal(result.stderr, 'oops\n');
});

test('timeout (error with killed true) resolves timedOut true', async () => {
  const error = Object.assign(new Error('timed out'), { killed: true, code: null, signal: 'SIGTERM' });
  const { fakeExecFile } = makeFakeExecFile({ error });
  const runner = createRunner({ execFile: fakeExecFile });
  const result = await runner.run('docker', ['--version'], { timeoutMs: 1000 });
  assert.equal(result.ok, false);
  assert.equal(result.timedOut, true);
  assert.equal(result.code, null);
});

test('ENOENT error resolves errorCode ENOENT', async () => {
  const error = Object.assign(new Error('docker ENOENT'), { code: 'ENOENT' });
  const { fakeExecFile } = makeFakeExecFile({ error });
  const runner = createRunner({ execFile: fakeExecFile });
  const result = await runner.run('docker', ['--version'], { timeoutMs: 1000 });
  assert.equal(result.ok, false);
  assert.equal(result.code, null);
  assert.equal(result.errorCode, 'ENOENT');
  assert.equal(result.timedOut, false);
});

test('output longer than 4000 characters is cut to 4000', async () => {
  const { fakeExecFile } = makeFakeExecFile({ stdout: 'x'.repeat(5000), stderr: 'y'.repeat(5000) });
  const runner = createRunner({ execFile: fakeExecFile });
  const result = await runner.run('docker', ['--version'], { timeoutMs: 1000 });
  assert.equal(result.stdout.length, 4000);
  assert.equal(result.stdout, 'x'.repeat(4000));
  assert.equal(result.stderr.length, 4000);
  assert.equal(result.stderr, 'y'.repeat(4000));
});

test('rejects with TypeError for a file not in allowedFiles', async () => {
  const { fakeExecFile, calls } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  await assert.rejects(runner.run('sh', ['-c', 'echo hi'], { timeoutMs: 1000 }), TypeError);
  assert.equal(calls.length, 0);
});

test('rejects with TypeError for args that are not an array of strings', async () => {
  const { fakeExecFile } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  await assert.rejects(runner.run('docker', 'not-an-array', { timeoutMs: 1000 }), TypeError);
  await assert.rejects(runner.run('docker', ['ok', 42], { timeoutMs: 1000 }), TypeError);
  await assert.rejects(runner.run('docker', [null], { timeoutMs: 1000 }), TypeError);
});

test('rejects with TypeError for an argument containing a NUL character', async () => {
  const { fakeExecFile } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  await assert.rejects(runner.run('docker', ['a\0b'], { timeoutMs: 1000 }), TypeError);
});

test('rejects with TypeError for an argument longer than 500 characters', async () => {
  const { fakeExecFile } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  await assert.rejects(runner.run('docker', ['x'.repeat(501)], { timeoutMs: 1000 }), TypeError);
});

test('rejects with TypeError for more than 64 arguments', async () => {
  const { fakeExecFile } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  const args = Array.from({ length: 65 }, () => 'x');
  await assert.rejects(runner.run('docker', args, { timeoutMs: 1000 }), TypeError);
});

test('rejects with TypeError for a missing or non-positive timeoutMs', async () => {
  const { fakeExecFile } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  await assert.rejects(runner.run('docker', ['--version'], {}), TypeError);
  await assert.rejects(runner.run('docker', ['--version']), TypeError);
  await assert.rejects(runner.run('docker', ['--version'], { timeoutMs: 0 }), TypeError);
  await assert.rejects(runner.run('docker', ['--version'], { timeoutMs: -1 }), TypeError);
  await assert.rejects(runner.run('docker', ['--version'], { timeoutMs: Number.NaN }), TypeError);
  await assert.rejects(runner.run('docker', ['--version'], { timeoutMs: Infinity }), TypeError);
  await assert.rejects(runner.run('docker', ['--version'], { timeoutMs: '1000' }), TypeError);
});

test('rejects with TypeError for a relative cwd', async () => {
  const { fakeExecFile } = makeFakeExecFile();
  const runner = createRunner({ execFile: fakeExecFile });
  await assert.rejects(
    runner.run('docker', ['--version'], { cwd: 'relative/path', timeoutMs: 1000 }),
    TypeError,
  );
  await assert.rejects(
    runner.run('docker', ['--version'], { cwd: 42, timeoutMs: 1000 }),
    TypeError,
  );
});

test('output buffer overflow is not reported as a timeout', async () => {
  const error = Object.assign(new Error('maxBuffer exceeded'), {
    killed: true,
    code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
  });
  const { fakeExecFile } = makeFakeExecFile({ error });
  const runner = createRunner({ execFile: fakeExecFile });
  const result = await runner.run('docker', ['--version'], { timeoutMs: 1000 });
  assert.equal(result.ok, false);
  assert.equal(result.timedOut, false);
  assert.equal(result.errorCode, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER');
});
