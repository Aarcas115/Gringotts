import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { findService, getServiceDefinitions, ramGuard } from '../src/services-config.js';

test('exactly two keys', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.deepEqual(Object.keys(definitions).sort(), ['minecraft', 'nextcloud']);
});

test('minecraft has composeServices equal to [mc]', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.deepEqual(definitions.minecraft.composeServices, ['mc']);
});

test('nextcloud has composeServices equal to [app, db]', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.deepEqual(definitions.nextcloud.composeServices, ['app', 'db']);
});

test('stop timeouts are 60 and 30', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.equal(definitions.minecraft.stopTimeoutSeconds, 60);
  assert.equal(definitions.nextcloud.stopTimeoutSeconds, 30);
});

test('projectDir is built from the homeDir argument', () => {
  const homeDir = '/home/ben';
  const definitions = getServiceDefinitions({ homeDir });
  assert.equal(definitions.minecraft.projectDir, path.join(homeDir, 'minecraft'));
  assert.equal(definitions.nextcloud.projectDir, path.join(homeDir, 'nextcloud'));
});

test('minecraft definition matches the specification', () => {
  const homeDir = '/home/ben';
  const definitions = getServiceDefinitions({ homeDir });
  const minecraft = definitions.minecraft;
  assert.equal(minecraft.label, 'Minecraft');
  assert.equal(minecraft.projectDir, path.join(homeDir, 'minecraft'));
  assert.deepEqual(minecraft.composeServices, ['mc']);
  assert.deepEqual(minecraft.containers, ['minecraft']);
  assert.equal(minecraft.stopTimeoutSeconds, 60);
  assert.equal(minecraft.startTimeoutSeconds, 300);
  assert.equal(minecraft.ramEstimateMb, 1800);
  assert.deepEqual(minecraft.readiness, { type: 'docker-health', container: 'minecraft' });
});

test('nextcloud definition matches the specification', () => {
  const homeDir = '/home/ben';
  const definitions = getServiceDefinitions({ homeDir });
  const nextcloud = definitions.nextcloud;
  assert.equal(nextcloud.label, 'Nextcloud');
  assert.equal(nextcloud.projectDir, path.join(homeDir, 'nextcloud'));
  assert.deepEqual(nextcloud.composeServices, ['app', 'db']);
  assert.deepEqual(nextcloud.containers, ['nextcloud-app-1', 'nextcloud-db-1']);
  assert.equal(nextcloud.stopTimeoutSeconds, 30);
  assert.equal(nextcloud.startTimeoutSeconds, 180);
  assert.equal(nextcloud.ramEstimateMb, 900);
  assert.deepEqual(nextcloud.readiness, {
    type: 'http',
    url: 'http://127.0.0.1:8080/status.php',
  });
});

test('definitions are deeply frozen', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.equal(Object.isFrozen(definitions), true);
  assert.equal(Object.isFrozen(definitions.minecraft), true);
  assert.equal(Object.isFrozen(definitions.minecraft.composeServices), true);
  assert.equal(Object.isFrozen(definitions.minecraft.containers), true);
  assert.equal(Object.isFrozen(definitions.minecraft.readiness), true);
  assert.equal(Object.isFrozen(definitions.nextcloud), true);
  assert.equal(Object.isFrozen(definitions.nextcloud.composeServices), true);
  assert.equal(Object.isFrozen(definitions.nextcloud.containers), true);
  assert.equal(Object.isFrozen(definitions.nextcloud.readiness), true);

  try {
    definitions.minecraft.label = 'Changed';
  } catch {}
  assert.equal(definitions.minecraft.label, 'Minecraft');

  try {
    definitions.minecraft.composeServices.push('playit');
  } catch {}
  assert.deepEqual(definitions.minecraft.composeServices, ['mc']);

  try {
    definitions.minecraft.readiness.type = 'changed';
  } catch {}
  assert.equal(definitions.minecraft.readiness.type, 'docker-health');

  try {
    definitions.nextcloud.readiness.url = 'http://example.invalid/';
  } catch {}
  assert.equal(definitions.nextcloud.readiness.url, 'http://127.0.0.1:8080/status.php');
});

test('findService returns null for playit, __proto__, constructor and toString', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.equal(findService(definitions, 'playit'), null);
  assert.equal(findService(definitions, '__proto__'), null);
  assert.equal(findService(definitions, 'constructor'), null);
  assert.equal(findService(definitions, 'toString'), null);
});

test('findService returns the definition for minecraft and nextcloud', () => {
  const definitions = getServiceDefinitions({ homeDir: '/home/ben' });
  assert.equal(findService(definitions, 'minecraft'), definitions.minecraft);
  assert.equal(findService(definitions, 'nextcloud'), definitions.nextcloud);
});

test('ramGuard thresholdMb is 300 and ramGuard is frozen', () => {
  assert.equal(ramGuard.thresholdMb, 300);
  assert.equal(Object.isFrozen(ramGuard), true);
  try {
    ramGuard.thresholdMb = 999;
  } catch {}
  assert.equal(ramGuard.thresholdMb, 300);
});
