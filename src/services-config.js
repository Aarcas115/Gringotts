import os from 'node:os';
import path from 'node:path';

export const ramGuard = Object.freeze({ thresholdMb: 300 });

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return Object.freeze(value);
}

export function getServiceDefinitions({ homeDir = os.homedir() } = {}) {
  const definitions = {
    minecraft: {
      label: 'Minecraft',
      projectDir: path.join(homeDir, 'minecraft'),
      composeServices: ['mc'],
      containers: ['minecraft'],
      stopTimeoutSeconds: 60,
      startTimeoutSeconds: 300,
      ramEstimateMb: 1800,
      readiness: { type: 'docker-health', container: 'minecraft' },
    },
    nextcloud: {
      label: 'Nextcloud',
      projectDir: path.join(homeDir, 'nextcloud'),
      composeServices: ['app', 'db'],
      containers: ['nextcloud-app-1', 'nextcloud-db-1'],
      stopTimeoutSeconds: 30,
      startTimeoutSeconds: 180,
      ramEstimateMb: 900,
      readiness: { type: 'http', url: 'http://127.0.0.1:8080/status.php' },
    },
  };
  return deepFreeze(definitions);
}

export function findService(definitions, name) {
  if (!definitions || typeof definitions !== 'object') {
    return null;
  }
  if (typeof name !== 'string') {
    return null;
  }
  if (!Object.hasOwn(definitions, name)) {
    return null;
  }
  return definitions[name];
}
