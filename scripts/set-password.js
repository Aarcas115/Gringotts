import { config } from '../src/config.js';
import { hashPassword, saveAuthRecord, loadAuthRecord } from '../src/auth.js';

if (process.stdin.isTTY !== true) {
  console.log('set-password needs an interactive terminal');
  process.exit(1);
}

function readLine(prompt, { hidden = false } = {}) {
  return new Promise((resolve) => {
    let value = '';
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    function onData(chunk) {
              chunk = chunk.replace(/\u001b(?:\[[0-9;]*[A-Za-z~]|O[A-Za-z])?/g, '');
      for (const ch of chunk) {
        if (ch === '\u0003') {
          process.stdin.removeListener('data', onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\r' || ch === '\n') {
          process.stdin.removeListener('data', onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0008' || ch === '\u007f') {
          if (value.length > 0) {
            const chars = Array.from(value);
            chars.pop();
            value = chars.join('');
            if (!hidden) {
              process.stdout.write('\b \b');
            }
          }
          continue;
        }
        if (ch < ' ' || ch === '\u007f') {
          continue;
        }
        value += ch;
        if (!hidden) {
          process.stdout.write(ch);
        }
      }
    }

    process.stdin.on('data', onData);
  });
}

let existing = null;
let loadFailed = false;
try {
  existing = loadAuthRecord(config.dataDir);
} catch {
  loadFailed = true;
}

if (existing !== null || loadFailed) {
  const answer = await readLine('data/auth.json already exists. Type yes to overwrite: ', { hidden: false });
  if (answer !== 'yes') {
    console.log('Cancelled.');
    process.exit(1);
  }
}

const password = await readLine('New password: ', { hidden: true });
const repeat = await readLine('Repeat password: ', { hidden: true });

if (password !== repeat) {
  console.log('Passwords do not match.');
  process.exit(1);
}
if (password.length < 12) {
  console.log('Password must be at least 12 characters.');
  process.exit(1);
}
if (password.length > 1024) {
  console.log('Password must be at most 1024 characters.');
  process.exit(1);
}

const record = await hashPassword(password);
saveAuthRecord(config.dataDir, record);
console.log('Password saved. Restart Gringotts for it to take effect.');
