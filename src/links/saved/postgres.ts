import * as z from "zod";

import type { Id } from "../../pacts/common";
import type {
  SaveLimitsDTO,
  SaveOutcome,
  ViewNameOutcome,
  ListedLibraryDTO,
  SavedLibraryStoreProtocol,
  StoredLibraryDTO,
  StoredViewDTO,
  ViewLink,
} from "../../pacts/saved";
import type { SqlProtocol } from "../sql/postgres";

/**
 * PostgreSQL compresses a long text value by itself, so `content` is stored
 * as it is. `octet_length` counts the bytes before that compression.
 *
 * `save_saved_library` holds a lock on the owner until its statement ends,
 * and then counts, so two saves of one owner cannot pass the limits together.
 * The function body is a string inside a `do` block, because the driver
 * accepts one statement without parameters.
 *
 * `forget_view_names` runs in the transaction that takes the nickname of an
 * owner away. A name that stayed would open the library to anyone who guesses
 * the address as soon as the owner takes another nickname.
 */
const SCHEMA = `do $$ begin
  create table if not exists saved_libraries (
    owner_id uuid not null references owners on delete cascade,
    id text not null,
    name text not null,
    revision text not null,
    content text not null,
    primary key (owner_id, id)
  );
  alter table saved_libraries add column if not exists view_token text unique;
  alter table saved_libraries add column if not exists view_name text;
  create unique index if not exists saved_libraries_view_name_key
    on saved_libraries (owner_id, view_name);
  execute $function$
    create or replace function save_saved_library(
      p_owner uuid, p_id text, p_name text, p_revision text, p_content text, p_seen text,
      p_max_libraries int, p_max_bytes bigint
    ) returns text language plpgsql as $body$
    declare
      others bigint;
      bytes bigint;
    begin
      perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 0));
      select count(*), coalesce(sum(octet_length(content)), 0) into others, bytes
        from saved_libraries where owner_id = p_owner and id <> p_id;
      if others >= p_max_libraries then return 'too-many'; end if;
      if bytes + octet_length(p_content) > p_max_bytes then return 'too-large'; end if;
      insert into saved_libraries (owner_id, id, name, revision, content)
        values (p_owner, p_id, p_name, p_revision, p_content)
        on conflict (owner_id, id) do update
          set name = excluded.name, revision = excluded.revision, content = excluded.content
          where saved_libraries.revision = p_seen;
      if found then return 'saved'; end if;
      return 'stale';
    end $body$
  $function$;
  create or replace function forget_view_names() returns trigger language plpgsql as $body$
  begin
    update saved_libraries set view_name = null
      where owner_id = new.id and view_name is not null;
    return null;
  end $body$;
  create or replace trigger forget_view_names after update of nickname on owners
    for each row when (new.nickname is null) execute function forget_view_names();
end $$`;

const OUTCOMES = ["saved", "stale", "too-many", "too-large"] as const;
const ref = { id: z.string(), name: z.string(), revision: z.string() };
const listedRows = z.array(
  z
    .object({ ...ref, view_token: z.string().nullable(), view_name: z.string().nullable() })
    .transform(({ view_token, view_name, ...listed }) => ({
      ...listed,
      viewToken: view_token,
      viewName: view_name,
    })),
);
const storedRows = z.array(z.object({ ...ref, content: z.string() }));
const viewRows = z.array(z.object({ ...ref, content: z.string(), curator: z.string().nullable() }));
const takenViewName = z.object({
  code: z.literal("23505"),
  constraint: z.literal("saved_libraries_view_name_key"),
});
const outcomeRows = z.tuple([z.object({ save_saved_library: z.enum(OUTCOMES) })]);

export class PostgresSavedLibraryStore implements SavedLibraryStoreProtocol {
  readonly #sql: SqlProtocol;

  private constructor(sql: SqlProtocol) {
    this.#sql = sql;
  }

  /** Brings the schema up to date. The table of owners must exist. */
  static async open(sql: SqlProtocol): Promise<PostgresSavedLibraryStore> {
    await sql.query(SCHEMA);
    return new PostgresSavedLibraryStore(sql);
  }

  async list(ownerId: Id): Promise<ListedLibraryDTO[]> {
    const { rows } = await this.#sql.query(
      "select id, name, revision, view_token, view_name from saved_libraries where owner_id = $1 order by name, id",
      [ownerId],
    );
    return listedRows.parse(rows);
  }

  async save(
    ownerId: Id,
    library: StoredLibraryDTO,
    seen: string | null,
    limits: SaveLimitsDTO,
  ): Promise<SaveOutcome> {
    const { rows } = await this.#sql.query(
      "select save_saved_library($1, $2, $3, $4, $5, $6, $7, $8)",
      [
        ownerId,
        library.id,
        library.name,
        library.revision,
        library.content,
        seen,
        limits.libraries,
        limits.bytes,
      ],
    );
    return outcomeRows.parse(rows)[0].save_saved_library;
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

  async setViewToken(ownerId: Id, id: Id, token: string | null): Promise<boolean> {
    // A link that goes off loses its name, so the name is free for another library of the owner.
    const { rows } = await this.#sql.query(
      `update saved_libraries
      set view_token = $3, view_name = case when $3::text is null then null else view_name end
      where owner_id = $1 and id = $2 returning id`,
      [ownerId, id, token],
    );
    return rows.length > 0;
  }

  async setViewName(ownerId: Id, id: Id, name: string | null): Promise<ViewNameOutcome> {
    try {
      // The lock on the owner makes a change of the nickname or the right wait, so no name lands after either is gone.
      const { rows } = await this.#sql.query(
        `update saved_libraries library set view_name = $3
        from (select id, nickname, names_view_links from owners where id = $1 for share) owner
        where library.owner_id = owner.id and library.id = $2
          and library.view_token is not null
          and ($3::text is null or (owner.names_view_links and owner.nickname is not null))
        returning library.id`,
        [ownerId, id, name],
      );
      if (rows.length > 0) return "set";
      const held = await this.#sql.query(
        "select id from saved_libraries where owner_id = $1 and id = $2",
        [ownerId, id],
      );
      return held.rows.length > 0 ? "refused" : "absent";
    } catch (error) {
      if (takenViewName.safeParse(error).success) return "taken";
      throw error;
    }
  }

  async viewed(link: ViewLink): Promise<StoredViewDTO | null> {
    const [condition, values]: [string, string[]] =
      link.kind === "viewLink"
        ? ["library.view_token = $1", [link.token]]
        : ["owners.nickname = $1 and library.view_name = $2", [link.nickname, link.name]];
    // PostgreSQL keeps no NUL character in a text, so no link has such an address.
    if (values.some((value) => value.includes("\0"))) return null;
    const { rows } = await this.#sql.query(
      `select library.id, library.name, library.revision, library.content,
        owners.nickname curator
      from saved_libraries library join owners on owners.id = library.owner_id
      where ${condition}`,
      values,
    );
    return viewRows.parse(rows)[0] ?? null;
  }
}
