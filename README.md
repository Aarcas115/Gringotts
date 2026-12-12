# Gringotts

## What it is

Gringotts is a single-user dashboard for a home server that starts and stops the Minecraft and Nextcloud containers and shows memory use. It listens only on 127.0.0.1 and is meant to be reached through Tailscale.

## Tests

    npm test
    npm run smoke

Neither command needs Docker.

## Setting the password and starting it (Linux server)

    npm run set-password
    npm start

The server must be restarted after the password is set or changed.

Checks to run on the server:

- `stat -c %a data/auth.json` must print 600
- `ss -ltn | grep 8787` must show 127.0.0.1:8787 and nothing else

The `data/` directory is never committed.
