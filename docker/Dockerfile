FROM ghcr.io/jdx/mise:2026.10.11-debian AS build

WORKDIR /app

COPY mise.toml package.json aube-lock.yaml ./

# The other tools in mise.toml check the repository; the build needs these two.
RUN mise trust && mise install aube node

RUN mise exec -- aube ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src

# Vite writes the address into the bundle; a container variable cannot change it.
ARG VITE_SIGNALING_URL
RUN test -n "$VITE_SIGNALING_URL" && mise run build

# The signaling server runs from node_modules and needs no build tools. aube
# links packages to a cache outside /app unless the global store is off.
RUN rm -rf node_modules \
    && mise exec -- aube install --prod --frozen-lockfile --disable-global-virtual-store

FROM node:26-alpine AS prod

COPY --from=caddy:2.10-alpine /usr/bin/caddy /usr/bin/caddy

WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist /srv
COPY docker/Caddyfile /etc/caddy/Caddyfile

USER 1000:1000

EXPOSE 8080

# Caddy passes this path to the signaling server, so one request probes both.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["wget", "-qO", "/dev/null", "http://127.0.0.1:8080/signaling"]

# The signaling server is the process Docker watches: when it exits, the
# container exits and Docker restarts both. A dead Caddy fails the health
# check. The trap makes `docker stop` immediate.
CMD ["sh", "-c", "trap 'exit 0' TERM INT; caddy run --config /etc/caddy/Caddyfile & node node_modules/y-webrtc/bin/server.js & wait $!; exit 1"]
