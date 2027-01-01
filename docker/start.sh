#!/bin/sh
# The Caddyfile forwards to fixed local ports, so a PORT or HOST set by the
# platform must not move a server. The trap makes `docker stop` immediate.
trap 'exit 0' TERM INT

caddy run --config /etc/caddy/Caddyfile &
HOST=127.0.0.1 PORT=4444 node dist-signaling/inits.signaling.js &

# The save service runs only with a database. It restarts alone, so a database
# that is down does not stop the app.
if [ -n "$DATABASE_URL" ]; then
  while true; do
    HOST=127.0.0.1 PORT=4445 node dist-service/inits.service.js
    sleep 5
  done &
fi

# Caddy or the signaling server exiting ends the container, so Docker restarts
# all of them.
wait -n
exit 1
