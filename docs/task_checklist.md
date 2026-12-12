# Task checklist: Gringotts

Legend: `[ ]` not started, `[~]` implemented by the agent, awaiting owner verification, `[x]` verified by the owner with real output. Only the owner sets `[x]`.

---

## Task 1: Core server and login

### 1.1 Project skeleton and config
- [x] `package.json`: name "gringotts", "type": "module", private, scripts: `start` = `node src/server.js`, `test` = `node --test`, `set-password` = `node scripts/set-password.js`, `smoke` = `node scripts/smoke.js`. No dependencies.
- [x] `.gitattributes` containing exactly `* text=auto eol=lf`
- [x] `src/config.js` exports one frozen object: `host` fixed to `'127.0.0.1'` (not configurable), `port` (default 8787, overridable by the `PORT` env var only), `dataDir` (`./data` resolved from the project root), `sessionSeconds` 43200, lockout settings (`maxFailures` 5, `windowSeconds` 600, `lockSeconds` 300), `failDelayMs` 300, `maxBodyBytes` 4096.

### 1.2 HTTP helpers (`src/http-utils.js`)
- [x] `securityHeaders()` returns: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
- [x] `sendJson(res, status, body, extraHeaders)` applies the security headers plus `Cache-Control: no-store` and `Content-Type: application/json`.
- [x] `readJsonBody(req, maxBytes)` rejects with an error carrying `status` 413 when the body is too large (stop reading as soon as the limit is passed) and `status` 400 for invalid JSON.
- [x] `getBearerToken(req)` returns the token string or `null`.

### 1.3 Static files (`src/static.js`) and placeholder page
- [x] Exported pure function `resolveStaticPath(rootDir, urlPath)` returns an absolute file path inside `rootDir` or `null`. It must return `null` for: `..` segments, encoded `%2e%2e`, backslashes, null bytes (raw or `%00`), absolute paths, Windows drive letters, and malformed percent-encoding. `/` maps to `index.html`. Query strings are ignored.
- [x] `serveStatic(req, res, rootDir)` handles only GET and HEAD, sends correct Content-Type for html, css, js, svg, png, ico, json, sends the security headers, and returns 404 for unknown files.
- [x] `public/index.html`: a minimal page whose title and heading say "Gringotts". No inline script or style.
- [x] `test/static.test.js` (`node:test`): the resolver accepts `/` and `/app.js`, and rejects each of the cases listed above.

### 1.4 Passwords and sessions (`src/auth.js`)
- [x] `hashPassword(password)` uses `crypto.scrypt` with a random 16-byte salt and returns `{ salt, hash, params }` (hex or base64 strings). `verifyPassword(password, record)` uses `crypto.timingSafeEqual` and checks lengths first. Never log or store the plaintext password.
- [x] `createSessionStore({ now, ttlSeconds })` with `create()` (random 32-byte hex token), `isValid(token)`, `delete(token)`, and `purgeExpired()`. The clock `now` is injected (default `Date.now`). Expired tokens are removed on lookup. A purge timer, if any, must be `unref()`'d.
- [x] createSessionStore and createLoginLimiter throw a TypeError when their numeric settings are missing or not positive. saveAuthRecord writes a temporary file, sets mode 0o600 and renames it over auth.json. loadAuthRecord throws a generic error for invalid JSON and never includes file content in the message.

### 1.5 Login lockout (`src/auth.js`)
- [x] `createLoginLimiter({ now, maxFailures, windowSeconds, lockSeconds })` with `check()` returning `{ allowed, retryAfterSeconds }`, `recordFailure()` and `recordSuccess()`. After 5 failures within 10 minutes it locks for 5 minutes. A success before the limit resets the counter. The clock is injected.

### 1.6 Auth tests (`test/auth.test.js`)
- [x] Hash/verify round trip, wrong password fails, tampered hash fails.
- [x] Session create, lookup, expiry (using a fake clock), delete.
- [x] Limiter: five failures lock, success before five resets, lock expires after the lock time (fake clock).

### 1.7 Server and routes (`src/server.js`)
- [x] Loads `data/auth.json` if present. If it is missing, the server still starts and `POST /api/login` returns 503 `{"error":"password not set"}`.
- [x] `GET /api/health` (no auth) returns 200 `{"ok":true}`.
- [x] `POST /api/login` with body `{"password":"..."}`: returns 429 with a `Retry-After` header while locked (without running scrypt), 401 `{"error":"invalid credentials"}` after a 300 ms delay on a wrong password, 200 `{"token":"...","expiresInSeconds":43200}` on success.
- [x] `POST /api/logout` (auth required) deletes the session and returns `{"ok":true}`. `GET /api/me` (auth required) returns `{"ok":true}`.
- [x] Missing or invalid token returns 401 `{"error":"unauthorized"}`. Unknown `/api/*` path returns 404 JSON. Wrong method on a known path returns 405 JSON. Everything else goes to the static handler (`./public`).
- [x] One log line per request (method, path without query string, status). Unhandled errors return a generic 500 and log the detail. SIGTERM and SIGINT close the server and exit 0.
- [x] Binds to the host and port from `config.js` only.
- [x] When reading a request body fails with status 413, send the response with the header Connection: close and destroy the request socket after the response has finished (res.on('finish', () => req.destroy())). Set server.requestTimeout and server.headersTimeout to 10 seconds. The login handler must treat a missing or non-string password as an invalid request (400).
- [x] Create the stores with createSessionStore({ ttlSeconds: config.sessionSeconds }) and createLoginLimiter(config.lockout). Run setInterval(() => sessions.purgeExpired(), 60000).unref().
- [x] In the login handler, call limiter.check(). If it is allowed, call limiter.recordFailure() immediately and synchronously, before verifying the password. Call limiter.recordSuccess() only if the password matches. This stops parallel requests from bypassing the five-attempt limit.
- [x] If data/auth.json exists but cannot be loaded, refuse to start: log a generic message and exit with code 1. Do not fall back to the password-not-set behavior.

### 1.8 `scripts/set-password.js`
- [x] Asks for a password with hidden input, twice, minimum 12 characters, then writes `data/auth.json`. Creates `data/` with mode 0o700 and the file with mode 0o600 (these modes only take effect on Linux, set them anyway). Overwrites an existing file only after an explicit "yes".

### 1.9 `scripts/smoke.js`
- [x] Starts the server on a random free port with a temporary data directory and a test password, then checks and prints PASS/FAIL for each: health 200; wrong password 401; right password returns a token; `/api/me` is 401 without a token and 200 with one; after logout `/api/me` is 401; a raw request for `/../etc/passwd` sent with `node:http` (path not normalized) returns 404; an oversized body returns 413. Exits non-zero on any failure and removes the temporary directory.
- [x] To allow this, `src/server.js` exports a `createApp({ dataDir, port })` function and only auto-starts when run directly.
- [x] A second smoke check, on a separate app instance, fires 10 wrong-password logins in parallel. At most 5 may return 401 and the rest must return 429.
- [x] The parallel-lockout check runs last and on its own instance, so it does not lock the main smoke server.

### 1.10 README
- [x] `README.md` with three short sections: what Gringotts is, how to run the tests, how to set the password and start it on the server. Include the Linux-only checks the owner runs: `stat -c %a data/auth.json` should print 600, and `ss -ltn | grep 8787` should show 127.0.0.1.

### Owner verification (the agent never edits these)
- [x] V1: `npm test` passes (real output pasted).
- [x] V2: `npm run smoke` all PASS (real output pasted).
- [ ] V3: on the server, file mode 600 and bind on 127.0.0.1 only.
- [x] V4: Claude has audited `auth.js`, `static.js`, `server.js`.

---

## Task 2: Service control

### 2.1 Command runner (`src/exec.js`)
- [ ] `createRunner({ execFile, allowedFiles })` returns `{ run(file, args, { cwd, timeoutMs }) }`. `execFile` defaults to `child_process.execFile`, `allowedFiles` defaults to `['docker']`.
- [ ] `run` rejects with a TypeError (a bug, not a Docker failure) when: `file` is not in `allowedFiles`, `args` is not an array of strings, an argument contains a NUL character or is longer than 500 characters, there are more than 64 arguments, `timeoutMs` is not a positive finite number, or `cwd` is given but is not an absolute path.
- [ ] Otherwise `run` never rejects. It calls execFile with `shell: false`, `windowsHide: true`, `maxBuffer` 1 MB and `timeout: timeoutMs`, and resolves `{ ok, code, errorCode, timedOut, stdout, stderr }`: `ok` is true only for exit code 0, `code` is the numeric exit code or null, `errorCode` is a string like 'ENOENT' or null, `timedOut` is true when the process was killed by the timeout, stdout and stderr are cut to 4000 characters.

### 2.2 Docker wrapper (`src/docker.js`)
- [ ] `createDocker({ run })` returns `{ composeUp(service), composeStop(service), inspect(containerName) }`.
- [ ] `composeUp(service)` runs `docker compose up -d <services...>` with `cwd` = `service.projectDir` and a 120 s timeout. `composeStop(service)` runs `docker compose stop -t <stopTimeoutSeconds> <services...>` with a timeout of `(stopTimeoutSeconds + 30)` seconds. Both return the runner result unchanged.
- [ ] `service` is validated: `projectDir` is an absolute path, `composeServices` is a non-empty array of names matching `/^[A-Za-z0-9_-]+$/`, `stopTimeoutSeconds` is a positive integer. A violation throws a TypeError.
- [ ] `inspect(containerName)` accepts only names matching `/^[A-Za-z0-9][A-Za-z0-9_.-]*$/` (otherwise TypeError). It runs `docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' <name>` with a 10 s timeout and resolves `{ exists, status, health }`: on success `exists` is true and `status`/`health` come from splitting stdout on `|`; when stderr contains "No such" it resolves `{ exists: false, status: 'absent', health: 'none' }`; for any other failure (daemon down, timeout) it resolves `{ exists: null, status: 'unknown', health: 'unknown' }`. A failure is never reported as 'absent'.

### 2.3 Service definitions (`src/services-config.js`)
- [ ] `getServiceDefinitions({ homeDir })` returns a deeply frozen object with exactly two keys, `minecraft` and `nextcloud`. `homeDir` defaults to `os.homedir()`.
- [ ] `minecraft`: label 'Minecraft', `projectDir` = homeDir/minecraft, `composeServices` ['mc'] (never 'playit'), `containers` ['minecraft'], `stopTimeoutSeconds` 60, `startTimeoutSeconds` 300, `ramEstimateMb` 1800, `readiness` { type: 'docker-health', container: 'minecraft' }.
- [ ] `nextcloud`: label 'Nextcloud', `projectDir` = homeDir/nextcloud, `composeServices` ['app', 'db'], `containers` ['nextcloud-app-1', 'nextcloud-db-1'], `stopTimeoutSeconds` 30, `startTimeoutSeconds` 180, `ramEstimateMb` 900, `readiness` { type: 'http', url: 'http://127.0.0.1:8080/status.php' }.
- [ ] Exports `ramGuard = { thresholdMb: 300 }` (frozen) and `findService(definitions, name)`, which returns the definition or null. It must use `Object.hasOwn` so names like `__proto__` or `constructor` return null.

### 2.4 Tests for 2.1 to 2.3 (`test/exec.test.js`, `test/docker.test.js`, `test/services-config.test.js`)
- [ ] All with fakes. No test calls real Docker.

### 2.5 Readiness checks (`src/readiness.js`) (refined before its session)
- [ ] `createReadiness({ docker, httpGet })` with `check(definition)` resolving `{ state, detail }` where state is `down`, `starting`, `ready` or `unknown`. Minecraft: container health 'healthy' is ready, running but not healthy is starting, absent or exited is down. Nextcloud: both containers running, then an injected `httpGet` of the status URL must return JSON with `installed: true` and `maintenance: false` to be ready.

### 2.6 Service manager (`src/service-manager.js`) (refined before its session)
- [ ] States `stopped`, `starting`, `running`, `stopping`, `error`. One operation at a time per service. `start(name)` and `stop(name)` return immediately with `{ accepted, reason }`. Start polls readiness every 3 s until ready or `startTimeoutSeconds` (then `error`). Stop runs the graceful `composeStop`, then verifies the containers are down. Injected `sleep` and clock so tests run fast. State is derived from Docker at startup and on `refresh()`.

### 2.7 Service API (`src/services-api.js`) (refined before its session)
- [ ] `GET /api/services`, `POST /api/services/:name/start`, `POST /api/services/:name/stop`. Unknown name 404, busy 409, accepted 202. All require auth. A tiny hook in `src/server.js` is added by the owner by hand.

### 2.8 Owner verification
- [ ] V5: `npm test` passes.
- [ ] V6: on the server, start and stop both services through the API with curl, with real Docker.
- [ ] V7: Claude has audited `exec.js`, `docker.js`, `service-manager.js`.

## Task 3: System stats and RAM guard

- [ ] 3.x `/proc/meminfo` parser with an injectable file reader (MemTotal, MemAvailable, SwapTotal, SwapFree).
- [ ] 3.x `GET /api/stats` (memory and swap).
- [ ] 3.x `GET /api/stats/containers` (per-container memory via `docker stats --no-stream`, only on request).
- [ ] 3.x RAM guard: starting a service when estimated free memory afterwards is below the threshold returns 409 with the numbers, unless the request has `{"force":true}`.
- [ ] 3.x Tests with fakes.

## Task 4: Frontend

- [ ] 4.x Login view and logout, token kept in memory or sessionStorage, 401 sends the user back to login.
- [ ] 4.x Two toggles (Minecraft, Nextcloud). Disabled and grayed with a spinner in `starting` and `stopping`. Error state shown clearly.
- [ ] 4.x RAM guard dialog with "Stop the other service first" and "Start anyway".
- [ ] 4.x Optional task-manager panel, off by default. Polls only while open and the tab is visible (about every 4 s). Closing it stops all polling.
- [ ] 4.x No constant polling: load status once, poll only during a transition, manual refresh button.
- [ ] 4.x Dark, minimal, polished, works on a phone. No inline scripts or styles.

## Task 5: Deployment and hardening

- [ ] 5.x `deploy/gringotts.service` (systemd unit, runs as `ben`, restarts on failure, basic hardening options).
- [ ] 5.x `docs/DEPLOY.md`: pull, set password, install the unit, `tailscale serve` setup, how to update.
- [ ] 5.x End-to-end test checklist for the owner (login, both toggles, guard, panel, reboot persistence).
