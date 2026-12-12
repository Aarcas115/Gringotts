# Active Context: Gringotts

Read this first in every session. The top sections are stable. Only "Current state" and "Session log" at the bottom change.

## Purpose

Gringotts is a single-user admin dashboard for a home server (an old laptop running Ubuntu Server 26.04). It lets the owner:

- start and stop a Minecraft server and a Nextcloud instance with two toggles,
- see RAM and swap usage in an optional task-manager style panel,
- get a warning before starting a service if memory would run low.

One Node process serves BOTH the JSON API and the static web UI. It is reachable only from devices on the owner's Tailscale network.

## Locked decisions (do not change without the owner's approval)

- Node >= 20, ES modules, ZERO npm dependencies. Only `node:` built-ins.
- The server listens on 127.0.0.1:8787 ONLY. The host is not configurable. Tailscale Serve (set up by the owner in Task 5) provides private HTTPS in front of it.
- Single user, one password. Password stored as a scrypt hash in `data/auth.json`. Sessions are in memory (lost on restart, that is fine). Clients send `Authorization: Bearer <token>`.
- Login lockout is global, not per IP, because every request arrives from 127.0.0.1 through the proxy.
- The UI is plain HTML, CSS and JS served from `public/`. The Content-Security-Policy forbids inline scripts and inline styles, so UI code lives in separate files.
- Dark, minimal, polished look.
- The agent process itself must stay small (target < 60 MB RAM).

## Target server facts

- User `ben`, about 2.9 GB usable RAM plus about 7 GB swap. The two services cannot comfortably run together.
- Minecraft: Docker Compose project in `~/minecraft`. Service name `mc` (container name `minecraft`, has a Docker healthcheck). The same project also has a service `playit` (a tunnel). Gringotts must NEVER stop or start `playit`. Only ever act on the `mc` service.
- Nextcloud: Docker Compose project in `~/nextcloud`. Services `app` (container `nextcloud-app-1`, published on port 8080) and `db` (container `nextcloud-db-1`). Both are started and stopped together.
- Rough RAM needs, used by the RAM guard: Minecraft about 1800 MB, Nextcloud about 900 MB. The guard warns when available memory after the start would be below 300 MB. All three numbers live in one config object.
- Graceful stop timeouts: Minecraft 60 s (it must save the world), Nextcloud 30 s.
- Verified container names: minecraft (health: healthy), minecraft-playit-1, nextcloud-app-1, nextcloud-db-1. The Nextcloud status page check (/status.php) has not yet been verified against the real server.

## Conventions

- Development happens on Windows (PowerShell, VS Code). The code runs on Linux. Use `node:path` for all paths, LF line endings, and keep OS-specific code isolated in small functions.
- Anything that touches the OS (running commands, reading `/proc/meminfo`, the clock) is injected, so tests can replace it with a fake. No test may need Docker or Linux.
- Tests use `node:test`.
- Docker is only ever called with `execFile` and a fixed argument array. Never a shell string. Never an argument taken from a request.
- Keep files short. Comment only where the reason is not obvious.
- Do not add features that are not listed in the checklist.

## Security rules

- The repo is PUBLIC. Never put passwords, hashes, tokens, IP addresses or tailnet hostnames in any tracked file. `data/` and `.env*` stay untracked.
- Never log passwords, tokens or Authorization headers.
- Service names from requests are checked against an allowlist (`minecraft`, `nextcloud`). Anything else is a 404.
- Access to the Docker socket is equivalent to root. The API exposes only the fixed start and stop actions plus read-only status. Never an endpoint that runs arbitrary commands.

## Working rules for the coding agent

- Only edit the files named in the Task. Do not restructure, rename or rewrite other files.
- Aider cannot run commands. Do not write instructions to run tests, and never claim that tests pass. The owner runs everything and reports real output.
- Aider does not edit anything under docs/. The owner updates the checklist and this file by hand after reviewing the output.

## Current state

- Task 1 complete except V3. Task 2 in progress, starting with 2.1 to 2.4.

## Session log

- Implemented subtasks 1.1 to 1.3; awaiting owner verification.
- Applied corrections session to subtasks 1.1 to 1.3.
- Applied corrections to src/auth.js and tests, and updated the checklist.
- Auth code (1.4 to 1.6) corrected, tested and reviewed.
- Server, password script, smoke test and README done and audited.
