FROM ghcr.io/jdx/mise:2026.10.11-debian AS tools

WORKDIR /app

COPY mise.toml package.json aube-lock.yaml ./

# The other tools in mise.toml measure debt and build the docs site; the build needs these two.
RUN mise trust && mise install aube node

FROM tools AS deps

# The signaling server and the save service load their packages from
# node_modules and need no build tools. aube links packages to a cache
# outside /app unless the global
# store is off.
RUN mise exec -- aube install --prod --frozen-lockfile --disable-global-virtual-store

FROM tools AS build

RUN mise exec -- aube ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

# A set VITE_SIGNALING_URL points the bundle at a signaling server on another
# host. Unset, the page uses /signaling on its own address.
ARG VITE_SIGNALING_URL
RUN mise run build && mise run service:build && mise run signaling:build

# Keep this version in sync with `node` in mise.toml.
FROM node:26.15.1-alpine AS runtime

# Nothing in the image runs npm, and its bundled packages carry advisories.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# A copy of the whole file system leaves the removed files out of every layer.
FROM scratch AS prod

COPY --from=runtime / /

COPY --from=caddy:2.11.9-alpine /usr/bin/caddy /usr/bin/caddy

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist /srv
COPY --from=build /app/dist-service ./dist-service
COPY --from=build /app/dist-signaling ./dist-signaling
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY docker/start.sh ./start.sh

# The content policy of the Caddyfile lets the page contact the signaling
# server that the bundle points at.
ARG VITE_SIGNALING_URL
ENV VITE_SIGNALING_URL=$VITE_SIGNALING_URL

# The save service and the signaling server find the address of the browser
# behind two proxies: the platform's proxy and Caddy.
ENV PROXY_HOPS=2

USER 1000:1000

EXPOSE 8080

# Caddy passes this path to the signaling server, so one request probes both.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["wget", "-qO", "/dev/null", "http://127.0.0.1:8080/signaling"]

CMD ["sh", "start.sh"]
