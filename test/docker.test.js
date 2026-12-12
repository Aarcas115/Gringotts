import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { createDocker } from '../src/docker.js';
import { getServiceDefinitions } from '../src/services-config.js';

const homeDir = path.resolve('fake-home');
const definitions = getServiceDefinitions({ homeDir });
const minecraft = definitions.minecraft;
const nextcloud = definitions.nextcloud;

function makeFakeRun(result) {
  const calls = [];
  async function fakeRun(file, args, options) {
    calls.push({ file, args, options });
    return result;
  }
  return { fakeRun, calls };
}

const successResult = {
  ok: true,
  code: 0,
  errorCode: null,
  timedOut: false,
  stdout: '',
  stderr: '',
};

test('composeUp builds exactly compose up -d mc with minecraft cwd and 120000 ms timeout', async () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  const result = await docker.composeUp(minecraft);
  assert.equal(result, successResult);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'docker');
  assert.deepEqual(calls[0].args, ['compose', 'up', '-d', 'mc']);
  assert.equal(calls[0].options.cwd, minecraft.projectDir);
  assert.equal(calls[0].options.timeoutMs, 120000);
});

test('composeUp for nextcloud builds compose up -d app db', async () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  await docker.composeUp(nextcloud);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'docker');
  assert.deepEqual(calls[0].args, ['compose', 'up', '-d', 'app', 'db']);
  assert.equal(calls[0].options.cwd, nextcloud.projectDir);
  assert.equal(calls[0].options.timeoutMs, 120000);
});

test('composeStop builds compose stop -t 60 mc with timeout 90000', async () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  const result = await docker.composeStop(minecraft);
  assert.equal(result, successResult);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'docker');
  assert.deepEqual(calls[0].args, ['compose', 'stop', '-t', '60', 'mc']);
  assert.equal(calls[0].options.cwd, minecraft.projectDir);
  assert.equal(calls[0].options.timeoutMs, 90000);
});

test('composeStop for nextcloud builds compose stop -t 30 app db with timeout 60000', async () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  await docker.composeStop(nextcloud);
  assert.deepEqual(calls[0].args, ['compose', 'stop', '-t', '30', 'app', 'db']);
  assert.equal(calls[0].options.timeoutMs, 60000);
  assert.equal(calls[0].options.cwd, nextcloud.projectDir);
});

test('arguments of every compose call for minecraft never include playit', async () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  await docker.composeUp(minecraft);
  await docker.composeStop(minecraft);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.args.includes('playit'), false);
  }
  assert.equal(minecraft.composeServices.includes('playit'), false);
});

test('invalid service objects throw TypeError', () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });

  assert.throws(
    () => docker.composeUp({ ...minecraft, projectDir: 'relative/path' }),
    TypeError,
  );
  assert.throws(
    () => docker.composeStop({ ...minecraft, projectDir: 'relative/path' }),
    TypeError,
  );
  assert.throws(
    () => docker.composeUp({ ...minecraft, composeServices: [] }),
    TypeError,
  );
  assert.throws(
    () => docker.composeUp({ ...minecraft, composeServices: ['mc; rm -rf'] }),
    TypeError,
  );
  assert.throws(
    () => docker.composeStop({ ...minecraft, composeServices: ['mc; rm -rf'] }),
    TypeError,
  );
  assert.throws(
    () => docker.composeUp({ ...minecraft, stopTimeoutSeconds: 0 }),
    TypeError,
  );
  assert.throws(
    () => docker.composeStop({ ...minecraft, stopTimeoutSeconds: 0 }),
    TypeError,
  );
  assert.equal(calls.length, 0);
});

test('inspect parses running|healthy', async () => {
  const result = { ...successResult, stdout: 'running|healthy\n' };
  const { fakeRun, calls } = makeFakeRun(result);
  const docker = createDocker({ run: fakeRun });
  const inspected = await docker.inspect('minecraft');
  assert.deepEqual(inspected, { exists: true, status: 'running', health: 'healthy' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'docker');
  assert.deepEqual(calls[0].args, [
    'inspect',
    '--type',
    'container',
    '--format',
    '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}',
    'minecraft',
  ]);
  assert.equal(calls[0].options.timeoutMs, 10000);
});

test('inspect parses exited|none', async () => {
  const result = { ...successResult, stdout: 'exited|none' };
  const { fakeRun } = makeFakeRun(result);
  const docker = createDocker({ run: fakeRun });
  const inspected = await docker.inspect('minecraft');
  assert.deepEqual(inspected, { exists: true, status: 'exited', health: 'none' });
});

test('inspect with stderr containing No such object gives exists false and status absent', async () => {
  const result = {
    ok: false,
    code: 1,
    errorCode: null,
    timedOut: false,
    stdout: '',
    stderr: 'Error response from daemon: No such object: minecraft\n',
  };
  const { fakeRun } = makeFakeRun(result);
  const docker = createDocker({ run: fakeRun });
  const inspected = await docker.inspect('minecraft');
  assert.deepEqual(inspected, { exists: false, status: 'absent', health: 'none' });
});

test('inspect with any other failure gives exists null and status unknown', async () => {
  const result = {
    ok: false,
    code: 1,
    errorCode: null,
    timedOut: false,
    stdout: '',
    stderr: 'Cannot connect to the Docker daemon\n',
  };
  const { fakeRun } = makeFakeRun(result);
  const docker = createDocker({ run: fakeRun });
  const inspected = await docker.inspect('minecraft');
  assert.deepEqual(inspected, { exists: null, status: 'unknown', health: 'unknown' });
});

test('inspect timeout failure gives exists null and status unknown, never absent', async () => {
  const result = {
    ok: false,
    code: null,
    errorCode: null,
    timedOut: true,
    stdout: '',
    stderr: '',
  };
  const { fakeRun } = makeFakeRun(result);
  const docker = createDocker({ run: fakeRun });
  const inspected = await docker.inspect('minecraft');
  assert.deepEqual(inspected, { exists: null, status: 'unknown', health: 'unknown' });
});

test('invalid container names throw TypeError', () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  for (const name of ['', '-x', 'a b', 'a;b']) {
    assert.throws(() => docker.inspect(name), TypeError);
  }
  assert.equal(calls.length, 0);
});

test('compose service names cannot start with a dash', () => {
  const { fakeRun, calls } = makeFakeRun(successResult);
  const docker = createDocker({ run: fakeRun });
  for (const name of ['-d', '--help', '-']) {
    assert.throws(() => docker.composeUp({ ...minecraft, composeServices: [name] }), TypeError);
    assert.throws(() => docker.composeStop({ ...minecraft, composeServices: [name] }), TypeError);
  }
  assert.equal(calls.length, 0);
});
