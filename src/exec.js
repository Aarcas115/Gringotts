import { execFile as defaultExecFile } from 'node:child_process';
import path from 'node:path';

const MAX_BUFFER = 1024 * 1024;
const MAX_OUTPUT_CHARS = 4000;
const MAX_ARGS = 64;
const MAX_ARG_CHARS = 500;

export function createRunner({ execFile = defaultExecFile, allowedFiles = ['docker'] } = {}) {
  async function run(file, args, options = {}) {
    const { cwd, timeoutMs } = options ?? {};
    if (!allowedFiles.includes(file)) {
      throw new TypeError('file is not allowed');
    }
    if (!Array.isArray(args)) {
      throw new TypeError('args must be an array of strings');
    }
    if (args.length > MAX_ARGS) {
      throw new TypeError('too many arguments');
    }
    for (const arg of args) {
      if (typeof arg !== 'string') {
        throw new TypeError('args must be an array of strings');
      }
      if (arg.includes('\0')) {
        throw new TypeError('argument contains NUL character');
      }
      if (arg.length > MAX_ARG_CHARS) {
        throw new TypeError('argument is too long');
      }
    }
    if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new TypeError('timeoutMs must be a positive finite number');
    }
    if (cwd !== undefined && (typeof cwd !== 'string' || !path.isAbsolute(cwd))) {
      throw new TypeError('cwd must be an absolute path');
    }

    return new Promise((resolve) => {
      const execOptions = {
        shell: false,
        windowsHide: true,
        maxBuffer: MAX_BUFFER,
        timeout: timeoutMs,
      };
      if (cwd !== undefined) {
        execOptions.cwd = cwd;
      }
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      try {
        execFile(file, args, execOptions, (error, stdout, stderr) => {
          const out = stdout == null ? '' : String(stdout);
          const errText = stderr == null ? '' : String(stderr);
          if (!error) {
            done({
              ok: true,
              code: 0,
              errorCode: null,
              timedOut: false,
              stdout: out.slice(0, MAX_OUTPUT_CHARS),
              stderr: errText.slice(0, MAX_OUTPUT_CHARS),
            });
            return;
          }
          let code = null;
          let errorCode = null;
          if (typeof error.code === 'number') {
            code = error.code;
          } else if (typeof error.code === 'string') {
            errorCode = error.code;
          }
          done({
            ok: false,
            code,
            errorCode,
            timedOut: Boolean(error.killed) && typeof error.code !== 'string',
            stdout: out.slice(0, MAX_OUTPUT_CHARS),
            stderr: errText.slice(0, MAX_OUTPUT_CHARS),
          });
        });
      } catch (err) {
        let errorCode = null;
        if (err && typeof err.code === 'string') errorCode = err.code;
        done({
          ok: false,
          code: null,
          errorCode,
          timedOut: false,
          stdout: '',
          stderr: '',
        });
      }
    });
  }

  return { run };
}
