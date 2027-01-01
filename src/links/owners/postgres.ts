import * as z from "zod";

import type { Id } from "../../pacts/common";
import type { SqlProtocol } from "../sql/postgres";

import {
  type CreationLimitDTO,
  type LoginRecordDTO,
  type OwnerCreation,
  type OwnerPasskeyDTO,
  type OwnerProfileDTO,
  type OwnerStoreProtocol,
  type PasskeyAddition,
  type PasskeyDTO,
  type PasskeyRemoval,
} from "../../pacts/owners";

/**
 * One statement, so the driver accepts it without parameters. Every start runs it.
 *
 * `replace_codes` is a function because each statement in it sees the rows
 * committed before it starts. A renewal that waited for the owner row then
 * deletes the codes of the renewal it waited for. One statement would not.
 * The lock is `for no key update`: it makes two renewals of one owner wait for
 * each other, and it does not block the login that a spent code creates, which
 * holds a key share lock on the owner row.
 *
 * `create_owner` is a function for the same reason: its count sees the
 * creations of the address that it waited for.
 */
const SCHEMA = `do $$ begin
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
  -- A passkey from before the column is the one that its owner signed up with.
  if not exists (select from information_schema.columns
      where table_schema = current_schema()
        and table_name = 'passkeys' and column_name = 'created_at') then
    alter table passkeys add column created_at timestamptz;
    update passkeys set created_at = owners.created_at
      from owners where owners.id = passkeys.owner_id;
    alter table passkeys alter column created_at set default now();
    alter table passkeys alter column created_at set not null;
  end if;
  alter table passkeys add column if not exists label text not null default '';
  alter table owners add column if not exists nickname text unique;
  alter table owners add column if not exists names_view_links boolean not null default false;
  -- A login from before the column has no known start, so every reader takes it for an old one.
  alter table logins add column if not exists created_at timestamptz not null default 'epoch';
  create table if not exists recovery_codes (
    code_hash text primary key,
    owner_id uuid not null references owners on delete cascade
  );
  create or replace function replace_codes(p_owner uuid, p_hashes json, p_kept text) returns void
  language plpgsql as $f$
  begin
    perform 1 from owners where id = p_owner for no key update;
    delete from recovery_codes where owner_id = p_owner;
    insert into recovery_codes (code_hash, owner_id)
      select hash, p_owner from json_array_elements_text(p_hashes) hash;
    delete from logins where owner_id = p_owner and token_hash <> p_kept;
  end $f$;
  create or replace function create_owner(
    p_owner uuid, p_now timestamptz, p_address text, p_credential text, p_key text,
    p_counter bigint, p_hashes json, p_label text, p_since timestamptz, p_limit int
  ) returns boolean
  language plpgsql as $f$
  begin
    perform pg_advisory_xact_lock(hashtextextended(p_address, 0));
    if (select count(*) from owner_creations
        where address = p_address and created_at >= p_since) >= p_limit then
      return false;
    end if;
    insert into owners (id, created_at) values (p_owner, p_now);
    insert into owner_creations (address, created_at) values (p_address, p_now);
    insert into recovery_codes (code_hash, owner_id)
      select hash, p_owner from json_array_elements_text(p_hashes) hash;
    insert into passkeys (credential_id, owner_id, public_key, counter, created_at, label)
      values (p_credential, p_owner, p_key, p_counter, p_now, p_label);
    return true;
  end $f$;
end $$`;

const challengeRows = z.array(z.object({ owner_id: z.string().nullable() }));
const createdRows = z.tuple([z.object({ create_owner: z.boolean() })]);
const countRows = z.tuple([z.object({ count: z.coerce.number() })]);
const ownerRows = z.array(z.object({ owner_id: z.string() }));
const loginRows = z.array(
  z
    .object({ owner_id: z.string(), created_at: z.date() })
    .transform((row) => ({ ownerId: row.owner_id, started: row.created_at })),
);
const removalRows = z.tuple([z.object({ removed: z.coerce.number(), held: z.coerce.number() })]);
const ownerPasskeyRows = z.array(
  z
    .object({ credential_id: z.string(), created_at: z.date(), label: z.string() })
    .transform((row) => ({ id: row.credential_id, created: row.created_at, label: row.label })),
);
const passkeyRows = z.array(
  z
    .object({
      credential_id: z.string(),
      owner_id: z.string(),
      public_key: z.string(),
      // The driver gives a `bigint` column as text.
      counter: z.coerce.number(),
      label: z.string(),
    })
    .transform((row) => ({
      credentialId: row.credential_id,
      ownerId: row.owner_id,
      publicKey: row.public_key,
      counter: row.counter,
      label: row.label,
    })),
);

const profileRows = z.array(
  z
    .object({ nickname: z.string().nullable(), names_view_links: z.boolean() })
    .transform((row) => ({ nickname: row.nickname, namesViewLinks: row.names_view_links })),
);

const takenPasskey = z.object({ code: z.literal("23505"), constraint: z.literal("passkeys_pkey") });

const takenNickname = z.object({
  code: z.literal("23505"),
  constraint: z.literal("owners_nickname_key"),
});

export class PostgresOwnerStore implements OwnerStoreProtocol {
  readonly #sql: SqlProtocol;

  private constructor(sql: SqlProtocol) {
    this.#sql = sql;
  }

  /** Brings the schema up to date. */
  static async open(sql: SqlProtocol): Promise<PostgresOwnerStore> {
    await sql.query(SCHEMA);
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

  async createOwner(
    passkey: PasskeyDTO,
    address: string,
    now: Date,
    codeHashes: string[],
    limit: CreationLimitDTO,
  ): Promise<OwnerCreation> {
    try {
      // One function call, so the owner, the passkey, the recovery codes and the count are saved together or not at all.
      const { rows } = await this.#sql.query(
        "select create_owner($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        [
          passkey.ownerId,
          now,
          address,
          passkey.credentialId,
          passkey.publicKey,
          passkey.counter,
          JSON.stringify(codeHashes),
          passkey.label,
          limit.since,
          limit.owners,
        ],
      );
      return createdRows.parse(rows)[0].create_owner ? "created" : "too-many";
    } catch (error) {
      // The failed insert undoes the whole call, so a taken passkey leaves nothing behind.
      if (takenPasskey.safeParse(error).success) return "taken";
      throw error;
    }
  }

  async addPasskey(passkey: PasskeyDTO, now: Date): Promise<PasskeyAddition> {
    const { rows } = await this.#sql.query(
      `insert into passkeys (credential_id, owner_id, public_key, counter, created_at, label)
      values ($1, $2, $3, $4, $5, $6)
      on conflict (credential_id) do nothing returning credential_id`,
      [
        passkey.credentialId,
        passkey.ownerId,
        passkey.publicKey,
        passkey.counter,
        now,
        passkey.label,
      ],
    );
    return rows.length > 0 ? "added" : "taken";
  }

  async passkeys(ownerId: Id): Promise<OwnerPasskeyDTO[]> {
    const { rows } = await this.#sql.query(
      `select credential_id, created_at, label from passkeys where owner_id = $1
        order by created_at, credential_id`,
      [ownerId],
    );
    return ownerPasskeyRows.parse(rows);
  }

  async deletePasskey(
    ownerId: Id,
    credentialId: string,
    keptTokenHash: string,
  ): Promise<PasskeyRemoval> {
    // The count reads the locked rows. A second removal at the same moment waits for the lock, then counts without the passkey that the first one removed.
    const { rows } = await this.#sql.query(
      `with own as
        (select credential_id from passkeys where owner_id = $1 for update),
      gone as
        (delete from passkeys where owner_id = $1 and credential_id = $2
          and (select count(*) from own) > 1
          returning credential_id),
      ended as
        (delete from logins where owner_id = $1 and token_hash <> $3 and exists (select from gone))
      select
        (select count(*) from gone) removed,
        (select count(*) from own where credential_id = $2) held`,
      [ownerId, credentialId, keptTokenHash],
    );
    const [{ removed, held }] = removalRows.parse(rows);
    if (removed > 0) return "removed";
    return held > 0 ? "last" : "absent";
  }

  async labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void> {
    await this.#sql.query(
      "update passkeys set label = $3 where owner_id = $1 and credential_id = $2",
      [ownerId, credentialId, label],
    );
  }

  async replaceCodes(ownerId: Id, hashes: string[], keptTokenHash: string): Promise<void> {
    // One call, so the owner never holds both sets or none, and the logins end with the old set.
    await this.#sql.query("select replace_codes($1, $2, $3)", [
      ownerId,
      JSON.stringify(hashes),
      keptTokenHash,
    ]);
  }

  async spendCode(
    hash: string,
    { tokenHash, expires, started }: LoginRecordDTO,
    endedTokenHash: string | null,
  ): Promise<Id | null> {
    // One statement, so the code is gone and the old login ends only when the new one is saved.
    const { rows } = await this.#sql.query(
      `with spent as
        (delete from recovery_codes where code_hash = $1 returning owner_id),
      login as
        (insert into logins (token_hash, owner_id, expires_at, created_at)
          select $2, owner_id, $3, $4 from spent),
      ended as
        (delete from logins where token_hash = $5 and exists (select from spent))
      select owner_id from spent`,
      [hash, tokenHash, expires, started, endedTokenHash],
    );
    return ownerRows.parse(rows)[0]?.owner_id ?? null;
  }

  async countCodes(ownerId: Id): Promise<number> {
    const { rows } = await this.#sql.query(
      "select count(*) from recovery_codes where owner_id = $1",
      [ownerId],
    );
    return countRows.parse(rows)[0].count;
  }

  async profile(ownerId: Id): Promise<OwnerProfileDTO> {
    const { rows } = await this.#sql.query(
      "select nickname, names_view_links from owners where id = $1",
      [ownerId],
    );
    return profileRows.parse(rows)[0] ?? { nickname: null, namesViewLinks: false };
  }

  async setNickname(ownerId: Id, nickname: string | null): Promise<boolean> {
    try {
      await this.#sql.query("update owners set nickname = $2 where id = $1", [ownerId, nickname]);
      return true;
    } catch (error) {
      if (takenNickname.safeParse(error).success) return false;
      throw error;
    }
  }

  async passkey(credentialId: string): Promise<PasskeyDTO | null> {
    const { rows } = await this.#sql.query(
      "select credential_id, owner_id, public_key, counter, label from passkeys where credential_id = $1",
      [credentialId],
    );
    return passkeyRows.parse(rows)[0] ?? null;
  }

  async saveCounter(credentialId: string, counter: number): Promise<void> {
    await this.#sql.query(
      "update passkeys set counter = greatest(counter, $2) where credential_id = $1",
      [credentialId, counter],
    );
  }

  async saveLogin(
    { tokenHash, expires, started }: LoginRecordDTO,
    ownerId: Id,
    endedTokenHash: string | null,
  ): Promise<void> {
    // One statement, so the old login ends only when the new one is saved.
    await this.#sql.query(
      `with ended as
        (delete from logins where token_hash = $5)
      insert into logins (token_hash, owner_id, expires_at, created_at) values ($1, $2, $3, $4)`,
      [tokenHash, ownerId, expires, started, endedTokenHash],
    );
  }

  async heldLogin(tokenHash: string, now: Date): Promise<{ ownerId: Id; started: Date } | null> {
    const { rows } = await this.#sql.query(
      "select owner_id, created_at from logins where token_hash = $1 and expires_at > $2",
      [tokenHash, now],
    );
    return loginRows.parse(rows)[0] ?? null;
  }

  async deleteLogin(tokenHash: string): Promise<void> {
    await this.#sql.query("delete from logins where token_hash = $1", [tokenHash]);
  }

  async deleteOtherLogins(ownerId: Id, tokenHash: string): Promise<void> {
    await this.#sql.query("delete from logins where owner_id = $1 and token_hash <> $2", [
      ownerId,
      tokenHash,
    ]);
  }
}
