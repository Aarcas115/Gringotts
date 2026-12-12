import path from 'node:path';
import { fileURLToPath } from 'node:url';

const srcDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(srcDir, '..');

const envPort = Number.parseInt(process.env.PORT ?? '', 10);
const port =
  Number.isInteger(envPort) && envPort > 0 && envPort <= 65535 ? envPort : 8787;

export const config = Object.freeze({
  host: '127.0.0.1',
  port,
  dataDir: path.join(projectRoot, 'data'),
  sessionSeconds: 43200,
  lockout: Object.freeze({
    maxFailures: 5,
    windowSeconds: 600,
    lockSeconds: 300,
  }),
  failDelayMs: 300,
  maxBodyBytes: 4096,
});

export default config;
