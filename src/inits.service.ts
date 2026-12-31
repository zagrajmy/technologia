import { serve } from "@hono/node-server";
import { env } from "node:process";

import type { SqlProtocol } from "./links/sql/postgres";

import { createApi } from "./gates/api/hono/app";
import { ZodFileParser } from "./links/file/zod";
import { PostgresOwnerStore } from "./links/owners/postgres";
import { SimpleWebAuthnPasskeys } from "./links/passkey/simplewebauthn";
import { PostgresSavedLibraryStore } from "./links/saved/postgres";
import { OwnerService } from "./mills/owners";
import { SavedLibraryService } from "./mills/saved";
import { SAVED_LIBRARY_BYTES } from "./specs";

const SITE_NAME = "Technologia";

/** A database in a local folder stands in when none is named, so the service runs on a developer's machine as it is. */
async function database(): Promise<SqlProtocol> {
  if (env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: env.DATABASE_URL });
    // An idle connection that fails emits an error that would else end the process.
    pool.on("error", (error) => console.error(error));
    return pool;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  return new PGlite(".service-data");
}

const origin = env.APP_ORIGIN || "http://localhost:5173";
const hops = Number(env.PROXY_HOPS || 0);
if (!Number.isInteger(hops) || hops < 0) throw new Error("PROXY_HOPS is not a count of proxies.");

const sql = await database();
const owners = new OwnerService(
  await PostgresOwnerStore.open(sql),
  new SimpleWebAuthnPasskeys(SITE_NAME, origin),
);
const saved = new SavedLibraryService(
  await PostgresSavedLibraryStore.open(sql),
  new ZodFileParser(),
);
const api = createApi(owners, saved, { origin, hops, libraryBytes: SAVED_LIBRARY_BYTES });

// Only the same machine reaches the service unless HOST names another interface.
const hostname = env.HOST || "127.0.0.1";

serve({ fetch: api.fetch, port: Number(env.PORT || 4445), hostname }, ({ port }) => {
  console.log(`The save service listens on ${hostname}, port ${port}, for the app at ${origin}.`);
});
