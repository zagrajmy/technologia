import * as z from "zod";

import type { Id, OwnerStoreProtocol, PasskeyDTO } from "../../pacts";

/** The part of a PostgreSQL client that the store uses. */
export interface SqlProtocol {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * Each entry is one statement. The store runs the entries that it has not run yet, in order.
 * Add an entry to change a table; never edit an entry that has shipped.
 */
const MIGRATIONS = [
  `do $$ begin
  create table if not exists owners (
    id uuid primary key,
    created_at timestamptz not null
  );
  create table if not exists passkeys (
    credential_id text primary key,
    owner_id uuid not null references owners on delete cascade,
    public_key text not null,
    counter bigint not null
  );
  create table if not exists challenges (
    challenge text primary key,
    owner_id uuid,
    expires_at timestamptz not null
  );
  create table if not exists logins (
    token_hash text primary key,
    owner_id uuid not null references owners on delete cascade,
    expires_at timestamptz not null
  );
  create table if not exists owner_creations (
    address text not null,
    created_at timestamptz not null
  );
end $$`,
];

const challengeRows = z.array(z.object({ owner_id: z.string().nullable() }));
const countRows = z.tuple([z.object({ count: z.coerce.number() })]);
const ownerRows = z.array(z.object({ owner_id: z.string() }));
const passkeyRows = z.array(
  z
    .object({
      credential_id: z.string(),
      owner_id: z.string(),
      public_key: z.string(),
      // The driver gives a `bigint` column as text.
      counter: z.coerce.number(),
    })
    .transform((row) => ({
      credentialId: row.credential_id,
      ownerId: row.owner_id,
      publicKey: row.public_key,
      counter: row.counter,
    })),
);

export class PostgresOwnerStore implements OwnerStoreProtocol {
  readonly #sql: SqlProtocol;

  private constructor(sql: SqlProtocol) {
    this.#sql = sql;
  }

  /** Runs the migrations that the database has not run yet. */
  static async open(sql: SqlProtocol): Promise<PostgresOwnerStore> {
    await sql.query("create table if not exists migrations (applied_at timestamptz not null)");
    const [{ count: done }] = countRows.parse(
      (await sql.query("select count(*) from migrations")).rows,
    );
    // Each migration waits for the one before it.
    await MIGRATIONS.slice(done).reduce(async (before, migration) => {
      await before;
      await sql.query(migration);
      await sql.query("insert into migrations (applied_at) values ($1)", [new Date()]);
    }, Promise.resolve());
    return new PostgresOwnerStore(sql);
  }

  async prune(now: Date, creationsFrom: Date): Promise<void> {
    await this.#sql.query("delete from challenges where expires_at <= $1", [now]);
    await this.#sql.query("delete from logins where expires_at <= $1", [now]);
    await this.#sql.query("delete from owner_creations where created_at < $1", [creationsFrom]);
  }

  async saveChallenge(challenge: string, ownerId: Id | null, expires: Date): Promise<void> {
    await this.#sql.query(
      "insert into challenges (challenge, owner_id, expires_at) values ($1, $2, $3)",
      [challenge, ownerId, expires],
    );
  }

  async takeChallenge(challenge: string, now: Date): Promise<{ ownerId: Id | null } | null> {
    const { rows } = await this.#sql.query(
      "delete from challenges where challenge = $1 and expires_at > $2 returning owner_id",
      [challenge, now],
    );
    const [taken] = challengeRows.parse(rows);
    return taken ? { ownerId: taken.owner_id } : null;
  }

  async creationsSince(address: string, since: Date): Promise<number> {
    const { rows } = await this.#sql.query(
      "select count(*) from owner_creations where address = $1 and created_at >= $2",
      [address, since],
    );
    return countRows.parse(rows)[0].count;
  }

  async createOwner(passkey: PasskeyDTO, address: string, now: Date): Promise<void> {
    // One statement, so the owner, the passkey and the count are saved together or not at all.
    await this.#sql.query(
      `with
        new_owner as
          (insert into owners (id, created_at) values ($1, $2)),
        creation as
          (insert into owner_creations (address, created_at) values ($3, $2))
      insert into passkeys (credential_id, owner_id, public_key, counter) values ($4, $1, $5, $6)`,
      [passkey.ownerId, now, address, passkey.credentialId, passkey.publicKey, passkey.counter],
    );
  }

  async passkey(credentialId: string): Promise<PasskeyDTO | null> {
    const { rows } = await this.#sql.query(
      "select credential_id, owner_id, public_key, counter from passkeys where credential_id = $1",
      [credentialId],
    );
    return passkeyRows.parse(rows)[0] ?? null;
  }

  async saveCounter(credentialId: string, counter: number): Promise<void> {
    await this.#sql.query("update passkeys set counter = $2 where credential_id = $1", [
      credentialId,
      counter,
    ]);
  }

  async saveLogin(tokenHash: string, ownerId: Id, expires: Date): Promise<void> {
    await this.#sql.query(
      "insert into logins (token_hash, owner_id, expires_at) values ($1, $2, $3)",
      [tokenHash, ownerId, expires],
    );
  }

  async loginOwner(tokenHash: string, now: Date): Promise<Id | null> {
    const { rows } = await this.#sql.query(
      "select owner_id from logins where token_hash = $1 and expires_at > $2",
      [tokenHash, now],
    );
    return ownerRows.parse(rows)[0]?.owner_id ?? null;
  }

  async deleteLogin(tokenHash: string): Promise<void> {
    await this.#sql.query("delete from logins where token_hash = $1", [tokenHash]);
  }
}
