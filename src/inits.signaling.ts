import { env } from "node:process";

import { proxyHops } from "./gates/api/address";
import { createSignaling } from "./gates/api/ws/server";
import { SignalingService } from "./mills/signaling";
import { SIGNALING_MESSAGE_BYTES } from "./specs";

// Only the same machine reaches the server unless HOST names another interface.
const hostname = env.HOST || "127.0.0.1";
const port = Number(env.PORT || 4444);
const hops = proxyHops(env.PROXY_HOPS);

const server = createSignaling(new SignalingService(), {
  messageBytes: SIGNALING_MESSAGE_BYTES,
  hops,
});

server.listen(port, hostname, () => {
  // The bound address names the port that PORT "0" took.
  const bound = server.address();
  if (typeof bound !== "object" || bound === null) return;
  console.log(`The signaling server listens on ${bound.address}, port ${bound.port}.`);
});
