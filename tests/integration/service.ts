import { PGlite } from "@electric-sql/pglite";

import { createApi } from "../../src/gates/api/hono/app";
import { PostgresOwnerStore } from "../../src/links/owners/postgres";
import { SimpleWebAuthnPasskeys } from "../../src/links/passkey/simplewebauthn";
import { OwnerService } from "../../src/mills/owners";
import { ORIGIN } from "./passkeys";

// One database for a test file: a new one takes seconds to start. The wait
// happens here, outside the time limit of a test.
const database = new PGlite();
await database.waitReady;

/** The save service on an empty database, and a browser that keeps its cookie. */
export async function startService(origin = ORIGIN) {
  const store = await PostgresOwnerStore.open(database);
  await database.query("truncate owners, challenges, owner_creations cascade");
  const owners = new OwnerService(store, new SimpleWebAuthnPasskeys("Technologia", origin));
  const visitor = { address: "203.0.113.1" };
  const api = createApi(owners, { origin, hops: 0 });

  let cookie = "";
  const request: typeof fetch = async (path, init) => {
    const answer = await api.request(
      String(path),
      { ...init, headers: { ...init?.headers, Cookie: cookie, Origin: origin } },
      { incoming: { socket: { remoteAddress: visitor.address } } },
    );
    const [set] = answer.headers.getSetCookie();
    if (set) cookie = set.slice(0, set.indexOf(";"));
    return answer;
  };
  return { api, request, visitor };
}
