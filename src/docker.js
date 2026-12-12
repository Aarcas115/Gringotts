import path from 'node:path';

const SERVICE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const CONTAINER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const INSPECT_FORMAT = '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}';

function validateService(service) {
  if (!service || typeof service !== 'object') {
    throw new TypeError('service must be an object');
  }
  if (typeof service.projectDir !== 'string' || !path.isAbsolute(service.projectDir)) {
    throw new TypeError('projectDir must be an absolute path');
  }
  if (!Array.isArray(service.composeServices) || service.composeServices.length === 0) {
    throw new TypeError('composeServices must be a non-empty array');
  }
  for (const name of service.composeServices) {
    if (typeof name !== 'string' || !SERVICE_NAME_PATTERN.test(name)) {
      throw new TypeError('composeServices contains an invalid name');
    }
  }
  if (!Number.isInteger(service.stopTimeoutSeconds) || service.stopTimeoutSeconds <= 0) {
    throw new TypeError('stopTimeoutSeconds must be a positive integer');
  }
}

export function createDocker({ run } = {}) {
  if (typeof run !== 'function') {
    throw new TypeError('run must be a function');
  }

  function composeUp(service) {
    validateService(service);
    return run('docker', ['compose', 'up', '-d', ...service.composeServices], {
      cwd: service.projectDir,
      timeoutMs: 120000,
    });
  }

  function composeStop(service) {
    validateService(service);
    return run(
      'docker',
      ['compose', 'stop', '-t', String(service.stopTimeoutSeconds), ...service.composeServices],
      {
        cwd: service.projectDir,
        timeoutMs: (service.stopTimeoutSeconds + 30) * 1000,
      },
    );
  }

  function inspect(containerName) {
    if (typeof containerName !== 'string' || !CONTAINER_NAME_PATTERN.test(containerName)) {
      throw new TypeError('invalid container name');
    }
    let resultPromise;
    try {
      resultPromise = run('docker', ['inspect', '--type', 'container', '--format', INSPECT_FORMAT, containerName], {
        timeoutMs: 10000,
      });
    } catch {
      return Promise.resolve({ exists: null, status: 'unknown', health: 'unknown' });
    }
    return Promise.resolve(resultPromise).then(
      (result) => {
        if (result && result.ok) {
          const text = typeof result.stdout === 'string' ? result.stdout.trim() : '';
          const parts = text.split('|');
          if (parts.length === 2 && parts[0].length > 0 && parts[1].length > 0) {
            return { exists: true, status: parts[0], health: parts[1] };
          }
          return { exists: null, status: 'unknown', health: 'unknown' };
        }
        const stderr = result && typeof result.stderr === 'string' ? result.stderr : '';
        if (stderr.includes('No such')) {
          return { exists: false, status: 'absent', health: 'none' };
        }
        return { exists: null, status: 'unknown', health: 'unknown' };
      },
      () => ({ exists: null, status: 'unknown', health: 'unknown' }),
    );
  }

  return { composeUp, composeStop, inspect };
}
