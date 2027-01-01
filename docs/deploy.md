---
description: "Deploy Technologia as a static site over HTTPS with a WebRTC signaling server behind a TLS proxy, as one Docker image, or through a Coolify workflow."
---

# Deploy

`mise run build` writes a static site to `dist/`. Any static host can serve it
over HTTPS. Browsers give the app the random ids it needs only on HTTPS or on
`localhost`, so over plain HTTP the page stays blank.

Run the signaling server where browsers can reach it:
`PORT=4444 mise run signaling`. A site served over HTTPS needs a `wss://`
address, so put the server behind a proxy that terminates TLS. If the proxy
serves it at `/signaling` on the site's own address, the app needs no setting.
Otherwise set `VITE_SIGNALING_URL` to that address when you build.

The signaling server and the save service listen on `127.0.0.1`, so only a
proxy on the same machine reaches them. If the proxy runs on another machine,
set `HOST` to the address of the interface to listen on. `HOST=::` means every
interface over IPv4 and IPv6. `HOST=0.0.0.0` means every interface over IPv4
only, and also works on a machine with IPv6 turned off.

The signaling server limits each connection: 64 KiB for a message, 32 rooms at
a time and 300 messages in a minute. Sharing stays far below these limits. The
server closes a connection that goes above one of them, or that sends a
message it cannot read.

The signaling server also limits each network address: 200 open connections,
and 400 new connections in a minute. A browser tab holds one connection. The
server answers a connection above a limit with status 429, and the tab tries
again by itself. Behind a proxy the server sees the address of the proxy, so
set `PROXY_HOPS`. The table of settings below describes it. If the number is
too low, all users share the two limits.

The address of a named view link is a path, `/l/<nickname>/<name>`. The host
must answer each path under `/l/` with `index.html`. On a host that cannot,
named view links do not open, and everything else works. The Docker image
does this by itself.

The app uses public STUN servers and no TURN server. Two people who are both
behind strict firewalls may fail to connect.

The save service is optional. `mise run service` builds it into
`dist-service/` and starts it. A proxy must serve it at `/api` on the address
of the app. It reads five settings:

| Setting        | Holds                                                  | Default                    |
| -------------- | ------------------------------------------------------ | -------------------------- |
| `APP_ORIGIN`   | Address of the app page, such as `https://example.org` | `http://localhost:5173`    |
| `DATABASE_URL` | Address of the PostgreSQL database                     | The folder `.service-data` |
| `HOST`         | Network interface the service listens on               | `127.0.0.1`                |
| `PORT`         | Port the service listens on                            | `4445`                     |
| `PROXY_HOPS`   | Number of proxies between the browser and the service  | `0`                        |

A passkey is bound to the host name in `APP_ORIGIN`. If the host name changes,
every passkey stops working and no owner can log in. The service also
refuses every change that a page at another address sends.

The service lets one network address create five owners in an hour and start
30 passkey prompts in a minute, to sign up and to log in together. Behind a
proxy it sees the address of the proxy, so set `PROXY_HOPS`. Each proxy must
add the address it heard from to the `X-Forwarded-For` header. With a number
that is too low, all users share each limit. With a number that is too high, a
client can write its own address and escape the limits.

Each limit counts all the IPv6 addresses that share their first 64 bits as one
address, because a provider gives one client such a network. An IPv4 address
counts by itself.

## Let an owner name view links

An owner can give a view link a name only when you allow it. The app has no
page for this. Ask the owner for their nickname, then run one statement in
the database of the save service:

```sql
update owners set names_view_links = true where nickname = 'calm-otter-7';
```

The answer `UPDATE 1` means that the owner now has the right. `UPDATE 0`
means that no owner has this nickname. The right stays with the owner when
they change the nickname.

To take the right back, set `false`. The names that the owner gave stay, and
their addresses keep working. The owner can remove a name, but cannot set or
change one.

## Docker

`docker/Dockerfile` builds one image that holds the site, the signaling
server and the save service. Caddy serves the site on port 8080, passes
`/signaling` to the signaling server and passes `/api` to the save service.
Put a proxy that terminates TLS in front of it.

```bash
docker build -f docker/Dockerfile -t technologia .
docker run -p 8080:8080 technologia
```

The save service starts only when `DATABASE_URL` is set. Set `APP_ORIGIN`
with it:

```bash
docker run -p 8080:8080 \
  -e DATABASE_URL=postgres://user:password@host:5432/technologia \
  -e APP_ORIGIN=https://example.org \
  technologia
```

The service makes its tables in the database when it starts. The image sets
`PROXY_HOPS` to 2, for Caddy and one proxy in front of it. The signaling
server reads the same setting. Change it if more proxies stand in front of
the image. Each proxy must trust the one before it, or it drops the forwarded
address, and then all browsers share the limits of the save service and the
connection limits of the signaling server.

Caddy sends four security headers with every answer. They forbid a frame on
another site, keep the browser on HTTPS, forbid a guessed content type, and
let the page load and contact only its own address. To use a signaling server
on another host, pass its address when you build the image, and the page may
contact that server too:

```bash
docker build -f docker/Dockerfile -t technologia \
  --build-arg VITE_SIGNALING_URL=wss://signal.example.org .
```

## Coolify

The "Deploy to Coolify" workflow builds the image for `tech.radekmg.pl`,
pushes it to GHCR and tells Coolify to deploy it. You start it by hand, and a
reviewer of the `tech.radekmg.pl` GitHub Environment must approve each run.
To roll back, run the workflow on an older commit.

The Coolify application uses the "Docker Image" build pack with the image
`ghcr.io/zagrajmy/technologia`, the domain `https://tech.radekmg.pl` and the
exposed port 8080. The GitHub Environment holds four settings:

| Setting            | Kind     | Holds                                                         |
| ------------------ | -------- | ------------------------------------------------------------- |
| `COOLIFY_URL`      | variable | Address of the Coolify instance                               |
| `COOLIFY_APP_UUID` | variable | UUID of the Coolify application                               |
| `COOLIFY_TOKEN`    | secret   | Coolify API token that may write to the application           |
| `DATABASE_URL`     | secret   | Address of a PostgreSQL database that the container can reach |

Before each deploy, the workflow writes two environment variables to the
Coolify application: `DATABASE_URL` from the secret, and `APP_ORIGIN` with
`https://tech.radekmg.pl`. It replaces a value that someone set in Coolify by
hand. Coolify locks `DATABASE_URL`, so it never shows the value again.

## Backup

The save service keeps all its data in the database, and the container keeps
nothing. Back up that database.

With `DATABASE_URL` set, dump the PostgreSQL database:

```bash
pg_dump --format=custom --file=technologia.dump "$DATABASE_URL"
```

With no `DATABASE_URL`, the service keeps its data in the folder
`.service-data`. `pg_dump` cannot read that folder. Stop the service, then
copy the folder.

The dump holds every saved library, and the network addresses of recent
sign-ups (for IPv6, the first 64 bits), in readable form. Keep each backup private. Delete old backups on a
schedule, because the service removes an address at the first sign-up or login prompt that
starts an hour or more after the sign-up, but a backup keeps it.

Restore into an empty database, then start the service:

```bash
pg_restore --no-owner --dbname="$DATABASE_URL" technologia.dump
```

A restore returns the whole service to its state at the time of the backup.
Everything that changed after the backup is undone:

- A saved library that an owner made after the backup is gone. Each device
  still holds its own copy, so the owner can save it again.
- A library that an owner deleted after the backup comes back.
- A login that ended after the backup works again until it expires.
- A view link that an owner turned off after the backup is on again, and its
  old address shows the library to anyone. Ask owners to check their view
  links.
- A person who signed up after the backup cannot log in. The error is
  "Nobody signed up with this passkey". That person must sign up again before
  saving.

Passkeys that existed at the time of the backup work as before, if
`APP_ORIGIN` keeps its host name.

Run the backup on a schedule, and restore one backup as a test before you
rely on them.
