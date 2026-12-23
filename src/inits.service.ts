import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { env } from "node:process";

import { createApi } from "./gates/api/hono/app";
import { PostgresOwnerStore, type SqlProtocol } from "./links/owners/postgres";
import { SimpleWebAuthnPasskeys } from "./links/passkey/simplewebauthn";
import { clientAddress, OwnerService } from "./mills/owners";

const SITE_NAME = "Technologia";

/** A database in a local folder stands in when none is named, so the service runs on a developer's machine as it is. */
async function database(): Promise<SqlProtocol> {
  if (env.DATABASE_URL) {
    const { Pool } = await import("pg");
    return new Pool({ connectionString: env.DATABASE_URL });
  }
  const { PGlite } = await import("@electric-sql/pglite");
  return new PGlite(".service-data");
}

const origin = env.APP_ORIGIN || "http://localhost:5173";
const hops = Number(env.PROXY_HOPS || 0);
if (!Number.isInteger(hops) || hops < 0) throw new Error("PROXY_HOPS is not a count of proxies.");

const owners = new OwnerService(
  await PostgresOwnerStore.open(await database()),
  new SimpleWebAuthnPasskeys(SITE_NAME, origin),
);
const api = createApi(owners, {
  origin,
  address: (context) =>
    clientAddress(
      getConnInfo(context).remote.address ?? "",
      context.req.header("X-Forwarded-For"),
      hops,
    ),
});

serve({ fetch: api.fetch, port: Number(env.PORT || 4445) }, ({ port }) => {
  console.log(`The save service listens on port ${port} for the app at ${origin}.`);
});
