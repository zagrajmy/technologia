---
description: "Run Technologia on your machine: install the tools with mise, start the WebRTC signaling server on port 4444, then start the app and the save service."
---

# Getting started

--8<-- "README.md:run"

The app connects to `/signaling` on the address of the page. The dev server
passes that path to the signaling server on port 4444. To use a signaling
server on another host, set `VITE_SIGNALING_URL` to its address when you build.

The app asks `/api` on the address of the page for the save service, and the
dev server passes that path to port 4445. With no `DATABASE_URL` the service
keeps its data in the folder `.service-data`, so it needs no PostgreSQL on
your machine.
