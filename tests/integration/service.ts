import { PGlite } from "@electric-sql/pglite";

import { createApi } from "../../src/gates/api/hono/app";
import { ZodFileParser } from "../../src/links/file/zod";
import { PostgresOwnerStore } from "../../src/links/owners/postgres";
import { SimpleWebAuthnPasskeys } from "../../src/links/passkey/simplewebauthn";
import { PostgresSavedLibraryStore } from "../../src/links/saved/postgres";
import { OwnerService } from "../../src/mills/owners";
import { SavedLibraryService } from "../../src/mills/saved";
import { SAVED_LIBRARY_BYTES } from "../../src/specs";
import { ORIGIN } from "./passkeys";

// One database for a test file: a new one takes seconds to start. The wait
// happens here, outside the time limit of a test.
const database = new PGlite();
await database.waitReady;

/**
 * The save service and a browser that keeps its cookie. The database is empty
 * unless `keep` is set, which gives a second browser at the same owners.
 * `passTime` moves the clock of the service ahead.
 */
export async function startService(origin = ORIGIN, keep = false) {
  const store = await PostgresOwnerStore.open(database);
  if (!keep) await database.query("truncate owners, challenges, owner_creations cascade");
  let ahead = 0;
  const owners = new OwnerService(
    store,
    new SimpleWebAuthnPasskeys("Technologia", origin),
    () => new Date(Date.now() + ahead),
  );
  const visitor = { address: "203.0.113.1" };
  const saved = new SavedLibraryService(
    await PostgresSavedLibraryStore.open(database),
    new ZodFileParser(),
  );
  const api = createApi(owners, saved, { origin, hops: 0, libraryBytes: SAVED_LIBRARY_BYTES });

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
  /** What the person who runs the service does for a chosen owner. */
  const letName = (nickname: string) =>
    database.query("update owners set names_view_links = true where nickname = $1", [nickname]);
  const passTime = (ms: number) => {
    ahead += ms;
  };
  return { api, request, visitor, letName, passTime };
}
