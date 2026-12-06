FROM ghcr.io/jdx/mise:2026.10.11-debian AS tools

WORKDIR /app

COPY mise.toml package.json aube-lock.yaml ./

# The other tools in mise.toml check the repository; the build needs these two.
RUN mise trust && mise install aube node

FROM tools AS deps

# The signaling server runs from node_modules and needs no build tools. aube
# links packages to a cache outside /app unless the global store is off.
RUN mise exec -- aube install --prod --frozen-lockfile --disable-global-virtual-store

FROM tools AS build

RUN mise exec -- aube ci

COPY index.html tsconfig.json vite.config.ts ./
COPY docs/assets/favicon.png ./docs/assets/favicon.png
COPY src ./src

# A set VITE_SIGNALING_URL points the bundle at a signaling server on another
# host. Unset, the page uses /signaling on its own address.
ARG VITE_SIGNALING_URL
RUN mise run build

# Keep the major version equal to `node` in mise.toml.
FROM node:26-alpine AS prod

COPY --from=caddy:2.10-alpine /usr/bin/caddy /usr/bin/caddy

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist /srv
COPY docker/Caddyfile /etc/caddy/Caddyfile

USER 1000:1000

EXPOSE 8080

# Caddy passes this path to the signaling server, so one request probes both.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["wget", "-qO", "/dev/null", "http://127.0.0.1:8080/signaling"]

# Either process exiting ends the container, so Docker restarts both. The trap
# makes `docker stop` immediate. The Caddyfile forwards to 4444, so a PORT set
# by the platform must not move the signaling server.
CMD ["sh", "-c", "trap 'exit 0' TERM INT; caddy run --config /etc/caddy/Caddyfile & PORT=4444 node_modules/.bin/y-webrtc-signaling & wait -n; exit 1"]
