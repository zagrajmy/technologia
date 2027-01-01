import { env } from "node:process";

import { createSignaling } from "./gates/api/ws/server";
import { SignalingService } from "./mills/signaling";
import { SIGNALING_MESSAGE_BYTES } from "./specs";

// Only the same machine reaches the server unless HOST names another interface.
const hostname = env.HOST || "127.0.0.1";
const port = Number(env.PORT || 4444);

createSignaling(new SignalingService(), { messageBytes: SIGNALING_MESSAGE_BYTES }).listen(
  port,
  hostname,
  () => {
    console.log(`The signaling server listens on ${hostname}, port ${port}.`);
  },
);
