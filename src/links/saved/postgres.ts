import * as z from "zod";

import type {
  Id,
  SavedLibraryRefDTO,
  SavedLibraryStoreProtocol,
  StoredLibraryDTO,
} from "../../pacts";
import type { SqlProtocol } from "../owners/postgres";

/**
 * PostgreSQL compresses a long text value by itself, so `content` is stored
 * as it is. `octet_length` counts the bytes before that compression.
 */
const SCHEMA = `create table if not exists saved_libraries (
  owner_id uuid not null references owners on delete cascade,
  id text not null,
  name text not null,
  revision text not null,
  content text not null,
  primary key (owner_id, id)
)`;

const ref = { id: z.string(), name: z.string(), revision: z.string() };
const refRows = z.array(z.object(ref));
const storedRows = z.array(z.object({ ...ref, content: z.string() }));
// The driver gives a count and a sum as text.
const usageRows = z.tuple([z.object({ count: z.coerce.number(), bytes: z.coerce.number() })]);

export class PostgresSavedLibraryStore implements SavedLibraryStoreProtocol {
  readonly #sql: SqlProtocol;

  private constructor(sql: SqlProtocol) {
    this.#sql = sql;
  }

  /** Creates the table when it is missing. The table of owners must exist. */
  static async open(sql: SqlProtocol): Promise<PostgresSavedLibraryStore> {
    await sql.query(SCHEMA);
    return new PostgresSavedLibraryStore(sql);
  }

  async list(ownerId: Id): Promise<SavedLibraryRefDTO[]> {
    const { rows } = await this.#sql.query(
      "select id, name, revision from saved_libraries where owner_id = $1 order by name, id",
      [ownerId],
    );
    return refRows.parse(rows);
  }

  async usage(ownerId: Id, exceptId: Id): Promise<{ count: number; bytes: number }> {
    const { rows } = await this.#sql.query(
      `select count(*) as count, coalesce(sum(octet_length(content)), 0) as bytes
      from saved_libraries where owner_id = $1 and id <> $2`,
      [ownerId, exceptId],
    );
    return usageRows.parse(rows)[0];
  }

  async save(ownerId: Id, library: StoredLibraryDTO, seen: string | null): Promise<boolean> {
    // One statement, so no other save can change the stored copy between the check and the write.
    const { rows } = await this.#sql.query(
      `insert into saved_libraries (owner_id, id, name, revision, content)
      values ($1, $2, $3, $4, $5)
      on conflict (owner_id, id) do update
        set name = excluded.name, revision = excluded.revision, content = excluded.content
        where saved_libraries.revision = $6
      returning id`,
      [ownerId, library.id, library.name, library.revision, library.content, seen],
    );
    return rows.length > 0;
  }

  async load(ownerId: Id, id: Id): Promise<StoredLibraryDTO | null> {
    const { rows } = await this.#sql.query(
      "select id, name, revision, content from saved_libraries where owner_id = $1 and id = $2",
      [ownerId, id],
    );
    return storedRows.parse(rows)[0] ?? null;
  }

  async delete(ownerId: Id, id: Id): Promise<void> {
    await this.#sql.query("delete from saved_libraries where owner_id = $1 and id = $2", [
      ownerId,
      id,
    ]);
  }
}
