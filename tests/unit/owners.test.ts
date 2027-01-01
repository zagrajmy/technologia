import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerService } from "../../src/mills/owners";
import { TooManyRequestsError, type Id } from "../../src/pacts/common";
import {
  LastPasskeyError,
  NicknameError,
  PasskeyError,
  RecoveryCodeError,
  StaleLoginError,
  type OwnerStoreProtocol,
  type PasskeyDTO,
  type PasskeyPortProtocol,
} from "../../src/pacts/owners";
import { RECOVERY_CODE_ALPHABET } from "../../src/specs";

const NOON = new Date("2026-12-22T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ADDRESS = "203.0.113.1";
const CODE = /^([2-9A-HJ-NP-Z]{5}-){3}[2-9A-HJ-NP-Z]{5}$/;
const HASH = /^[\da-f]{64}$/;
const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/;

function setupOwners() {
  let now = NOON;
  const challenges = new Map<string, { ownerId: Id | null; expires: Date }>();
  const logins = new Map<string, { ownerId: Id; expires: Date; started: Date }>();
  const stored = new Map<string, PasskeyDTO>();
  const madeAt = new Map<string, Date>();
  const codes = new Map<string, Id>();
  const nicknames = new Map<Id, string>();
  const creations: Array<{ address: string; at: Date }> = [];
  const ownPasskeys = (ownerId: Id) =>
    [...stored.values()].filter((passkey) => passkey.ownerId === ownerId);
  const createdSince = (address: string, since: Date) =>
    creations.filter((made) => made.address === address && made.at >= since).length;

  const endOthers = (ownerId: Id, kept: string) => {
    for (const [hash, login] of logins) {
      if (login.ownerId === ownerId && hash !== kept) logins.delete(hash);
    }
  };

  const store = {
    prune: vi.fn<OwnerStoreProtocol["prune"]>(async () => {}),
    saveChallenge: vi.fn<OwnerStoreProtocol["saveChallenge"]>(
      async (challenge, ownerId, expires) => {
        challenges.set(challenge, { ownerId, expires });
      },
    ),
    takeChallenge: vi.fn<OwnerStoreProtocol["takeChallenge"]>(async (challenge, at) => {
      const taken = challenges.get(challenge);
      challenges.delete(challenge);
      return taken && taken.expires > at ? { ownerId: taken.ownerId } : null;
    }),
    creationsSince: vi.fn<OwnerStoreProtocol["creationsSince"]>(async (address, since) =>
      createdSince(address, since),
    ),
    createOwner: vi.fn<OwnerStoreProtocol["createOwner"]>(
      async (passkey, address, at, codeHashes, limit) => {
        if (createdSince(address, limit.since) >= limit.owners) return "too-many";
        stored.set(passkey.credentialId, passkey);
        madeAt.set(passkey.credentialId, at);
        creations.push({ address, at });
        for (const hash of codeHashes) codes.set(hash, passkey.ownerId);
        return "created";
      },
    ),
    addPasskey: vi.fn<OwnerStoreProtocol["addPasskey"]>(async (passkey, at) => {
      stored.set(passkey.credentialId, passkey);
      madeAt.set(passkey.credentialId, at);
      return "added";
    }),
    passkeys: vi.fn<OwnerStoreProtocol["passkeys"]>(async (ownerId) =>
      ownPasskeys(ownerId).map(({ credentialId, label }) => ({
        id: credentialId,
        created: madeAt.get(credentialId) ?? NOON,
        label,
      })),
    ),
    labelPasskey: vi.fn<OwnerStoreProtocol["labelPasskey"]>(
      async (ownerId, credentialId, label) => {
        const held = stored.get(credentialId);
        if (held?.ownerId === ownerId) stored.set(credentialId, { ...held, label });
      },
    ),
    deletePasskey: vi.fn<OwnerStoreProtocol["deletePasskey"]>(
      async (ownerId, credentialId, kept) => {
        const own = ownPasskeys(ownerId);
        if (!own.some((passkey) => passkey.credentialId === credentialId)) return "absent";
        if (own.length < 2) return "last";
        stored.delete(credentialId);
        endOthers(ownerId, kept);
        return "removed";
      },
    ),
    replaceCodes: vi.fn<OwnerStoreProtocol["replaceCodes"]>(async (ownerId, hashes, kept) => {
      for (const [hash, owner] of codes) if (owner === ownerId) codes.delete(hash);
      for (const hash of hashes) codes.set(hash, ownerId);
      endOthers(ownerId, kept);
    }),
    spendCode: vi.fn<OwnerStoreProtocol["spendCode"]>(
      async (hash, { tokenHash, expires, started }, ended) => {
        const owner = codes.get(hash) ?? null;
        if (owner === null) return null;
        codes.delete(hash);
        if (ended !== null) logins.delete(ended);
        logins.set(tokenHash, { ownerId: owner, expires, started });
        return owner;
      },
    ),
    countCodes: vi.fn<OwnerStoreProtocol["countCodes"]>(
      async (ownerId) => [...codes.values()].filter((owner) => owner === ownerId).length,
    ),
    profile: vi.fn<OwnerStoreProtocol["profile"]>(async (ownerId) => ({
      nickname: nicknames.get(ownerId) ?? null,
      namesViewLinks: false,
    })),
    setNickname: vi.fn<OwnerStoreProtocol["setNickname"]>(async (ownerId, nickname) => {
      const taken = [...nicknames].some(([owner, held]) => held === nickname && owner !== ownerId);
      if (taken) return false;
      if (nickname === null) nicknames.delete(ownerId);
      else nicknames.set(ownerId, nickname);
      return true;
    }),
    passkey: vi.fn<OwnerStoreProtocol["passkey"]>(
      async (credentialId) => stored.get(credentialId) ?? null,
    ),
    saveCounter: vi.fn<OwnerStoreProtocol["saveCounter"]>(async () => {}),
    saveLogin: vi.fn<OwnerStoreProtocol["saveLogin"]>(
      async ({ tokenHash, expires, started }, ownerId, ended) => {
        if (ended !== null) logins.delete(ended);
        logins.set(tokenHash, { ownerId, expires, started });
      },
    ),
    heldLogin: vi.fn<OwnerStoreProtocol["heldLogin"]>(async (tokenHash, at) => {
      const login = logins.get(tokenHash);
      return login && login.expires > at
        ? { ownerId: login.ownerId, started: login.started }
        : null;
    }),
    deleteLogin: vi.fn<OwnerStoreProtocol["deleteLogin"]>(async (tokenHash) => {
      logins.delete(tokenHash);
    }),
    deleteOtherLogins: vi.fn<OwnerStoreProtocol["deleteOtherLogins"]>(async (ownerId, kept) =>
      endOthers(ownerId, kept),
    ),
  };

  let prompts = 0;
  const prompt = async () => {
    prompts += 1;
    return { options: { prompt: prompts }, challenge: `challenge-${prompts}` };
  };
  /** A response is the claim itself: the port of the test reads nothing else. */
  const passkeys = {
    creationPrompt: vi.fn<PasskeyPortProtocol["creationPrompt"]>(prompt),
    loginPrompt: vi.fn<PasskeyPortProtocol["loginPrompt"]>(prompt),
    claim: vi.fn<PasskeyPortProtocol["claim"]>((response) => {
      if (!isClaim(response)) throw new PasskeyError("bad");
      return response;
    }),
    verifyCreation: vi.fn<PasskeyPortProtocol["verifyCreation"]>(async (response) => ({
      credentialId: isClaim(response) ? response.credentialId : "",
      publicKey: "key",
      counter: 0,
    })),
    verifyLogin: vi.fn<PasskeyPortProtocol["verifyLogin"]>(async () => 8),
  };

  const service = new OwnerService(store, passkeys, () => now);
  /** Creates an owner with the passkey `credentialId` and gives the login. */
  const create = async (credentialId: string, address = ADDRESS, label = "") => {
    await service.beginCreation(address);
    const response = { challenge: `challenge-${prompts}`, credentialId };
    return service.finishCreation(address, response, label);
  };
  /** Attaches the passkey `credentialId` to the owner. */
  const attach = async (ownerId: Id, credentialId: string, label = "") => {
    await service.beginPasskey(freshLogin(ownerId));
    const response = { challenge: `challenge-${prompts}`, credentialId };
    await service.finishPasskey(ownerId, response, label);
  };
  /** The held login of a token that works. */
  const held = async (token: string) => {
    const login = await service.heldLogin(token);
    if (!login) throw new Error("no login");
    return login;
  };
  return {
    service,
    store,
    passkeys,
    held,
    create,
    attach,
    creations,
    passTime: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

/** A fresh login of the owner, for a change that needs one. */
const freshLogin = (ownerId: Id) => ({ owner: { id: ownerId }, tokenHash: "kept", fresh: true });

function isClaim(response: unknown): response is { challenge: string; credentialId: string } {
  return typeof response === "object" && response !== null && "challenge" in response;
}

describe("OwnerService", () => {
  let setup: ReturnType<typeof setupOwners>;
  beforeEach(() => {
    setup = setupOwners();
  });

  it("starts a creation with the options for a passkey named by the day", async () => {
    const { service, store, passkeys } = setup;
    expect(await service.beginCreation(ADDRESS)).toEqual({ prompt: 1 });
    expect(passkeys.creationPrompt).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(UUID),
      "Technologia 2026-12-22",
      [],
    );
    const ownerId = passkeys.creationPrompt.mock.calls[0]?.[0];
    expect(store.saveChallenge).toHaveBeenCalledExactlyOnceWith(
      "challenge-1",
      ownerId,
      new Date(NOON.getTime() + 5 * MINUTE),
    );
  });

  it("gives each creation an owner of its own", async () => {
    const { service, passkeys } = setup;
    await service.beginCreation(ADDRESS);
    await service.beginCreation(ADDRESS);
    const [first, second] = passkeys.creationPrompt.mock.calls;
    expect(first?.[0]).not.toBe(second?.[0]);
  });

  it("forgets what ended when a creation or a login starts", async () => {
    const { service, store } = setup;
    const hourAgo = new Date(NOON.getTime() - HOUR);
    await service.beginCreation(ADDRESS);
    expect(store.prune).toHaveBeenCalledExactlyOnceWith(NOON, hourAgo);
    await service.beginLogin(ADDRESS);
    expect(store.prune).toHaveBeenCalledTimes(2);
    expect(store.prune).toHaveBeenLastCalledWith(NOON, hourAgo);
  });

  it("creates the owner of the challenge with the verified passkey and logs them in", async () => {
    const { service, store, passkeys, create } = setup;
    const login = await create("passkey-a");
    const ownerId = passkeys.creationPrompt.mock.calls[0]?.[0];

    expect(passkeys.verifyCreation).toHaveBeenCalledExactlyOnceWith(
      { challenge: "challenge-1", credentialId: "passkey-a" },
      "challenge-1",
    );
    expect(store.createOwner).toHaveBeenCalledExactlyOnceWith(
      { credentialId: "passkey-a", publicKey: "key", counter: 0, ownerId, label: "" },
      ADDRESS,
      NOON,
      expect.any(Array),
      { since: new Date(NOON.getTime() - 60 * 60_000), owners: 5 },
    );
    expect(login).toEqual({
      owner: { id: ownerId },
      token: expect.stringMatching(/^[\da-f-]{72}$/),
      expires: new Date(NOON.getTime() + 30 * DAY),
      codes: expect.any(Array),
    });
    expect((await service.heldLogin(login.token))?.owner).toEqual({ id: ownerId });
  });

  it("gives a new owner eight recovery codes and keeps only their hashes", async () => {
    const { store, create } = setup;
    const { owner, codes } = await create("passkey-a");
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(CODE);
    const [passkey, , , hashes] = store.createOwner.mock.calls[0] ?? [];
    expect(passkey?.ownerId).toBe(owner.id);
    expect(hashes).toHaveLength(8);
    expect(new Set(hashes).size).toBe(8);
    for (const hash of hashes ?? []) expect(hash).toMatch(HASH);
    expect(store.replaceCodes).not.toHaveBeenCalled();
  });

  it("gives no login and no codes when the owner cannot be saved", async () => {
    const { store, create } = setup;
    store.createOwner.mockRejectedValueOnce(new Error("write failed"));
    await expect(create("passkey-a")).rejects.toThrow("write failed");
    expect(store.replaceCodes).not.toHaveBeenCalled();
    expect(store.saveLogin).not.toHaveBeenCalled();
  });

  it("refuses a new owner whose passkey has an owner already, and gives no login", async () => {
    const { store, create } = setup;
    store.createOwner.mockResolvedValueOnce("taken");
    await expect(create("passkey-a")).rejects.toThrow(
      new PasskeyError("This passkey is in use already. Make a new one."),
    );
    expect(store.saveLogin).not.toHaveBeenCalled();
  });

  it("draws recovery code letters evenly, because the alphabet length divides 256", () => {
    expect(256 % RECOVERY_CODE_ALPHABET.length).toBe(0);
  });

  it("uses every letter of the alphabet in recovery codes", async () => {
    const { service } = setup;
    // 100 sets hold 16 000 letters, so a letter that the codes can hold is in them.
    const sets = await Promise.all(
      Array.from({ length: 100 }, () => service.newCodes(freshLogin("owner"))),
    );
    const letters = new Set(sets.flat().join("").replaceAll("-", ""));
    expect([...letters].toSorted().join("")).toBe("23456789ABCDEFGHJKLMNPQRSTUVWXYZ");
  });

  it("logs in the owner of a recovery code", async () => {
    const { service, create, passTime } = setup;
    const { owner, codes } = await create("passkey-a");
    passTime(DAY);
    const login = await service.loginWithCode(codes[3] ?? "");
    expect(login).toEqual({
      owner,
      token: expect.stringMatching(/^[\da-f-]{72}$/),
      expires: new Date(NOON.getTime() + 31 * DAY),
    });
    expect((await service.heldLogin(login.token))?.owner).toEqual(owner);
  });

  it("reads a recovery code that a person typed with small letters, spaces and no hyphens", async () => {
    const { service, create } = setup;
    const { owner, codes } = await create("passkey-a");
    const typed = ` ${(codes[0] ?? "").toLowerCase().replaceAll("-", " ")}\n`;
    expect((await service.loginWithCode(typed)).owner).toEqual(owner);
    const joined = (codes[1] ?? "").replaceAll("-", "");
    expect((await service.loginWithCode(joined)).owner).toEqual(owner);
  });

  it("refuses a recovery code the second time", async () => {
    const { service, store, create } = setup;
    const { codes } = await create("passkey-a");
    const code = codes[0] ?? "";
    await service.loginWithCode(code);
    const spent = store.spendCode.mock.calls.length;
    await expect(service.loginWithCode(code)).rejects.toThrow(
      new RecoveryCodeError("No recovery code that still works matches this text."),
    );
    expect(store.spendCode).toHaveBeenCalledTimes(spent + 1);
    expect(store.saveLogin).toHaveBeenCalledOnce();
  });

  it("saves the login of a recovery code together with the code, and no other login", async () => {
    const { service, store, create } = setup;
    const { codes } = await create("passkey-a");
    store.saveLogin.mockClear();
    const login = await service.loginWithCode(codes[0] ?? "");
    expect(store.saveLogin).not.toHaveBeenCalled();
    expect(store.spendCode).toHaveBeenLastCalledWith(
      expect.stringMatching(HASH),
      { tokenHash: expect.stringMatching(HASH), expires: login.expires, started: NOON },
      null,
    );
  });

  it("keeps the recovery code usable when the write fails", async () => {
    const { service, store, create } = setup;
    const { owner, codes } = await create("passkey-a");
    store.spendCode.mockRejectedValueOnce(new Error("write failed"));
    await expect(service.loginWithCode(codes[0] ?? "")).rejects.toThrow("write failed");
    expect((await service.loginWithCode(codes[0] ?? "")).owner).toEqual(owner);
  });

  it("refuses a recovery code with one wrong letter", async () => {
    const { service, create } = setup;
    const { codes } = await create("passkey-a");
    const wrong = (codes[0] ?? "").replace(/[A-Z]/, (letter) => (letter === "A" ? "B" : "A"));
    await expect(service.loginWithCode(wrong)).rejects.toThrow(RecoveryCodeError);
  });

  it("refuses a recovery code that no owner has", async () => {
    const { service, create } = setup;
    await create("passkey-a");
    await expect(service.loginWithCode("ABCDE-FGHJK-LMNPQ-RSTUV")).rejects.toThrow(
      RecoveryCodeError,
    );
    await expect(service.loginWithCode("")).rejects.toThrow(RecoveryCodeError);
  });

  it("finds the owner of a recovery code among all owners", async () => {
    const { service, create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    expect((await service.loginWithCode(second.codes[0] ?? "")).owner).toEqual(second.owner);
    expect((await service.loginWithCode(first.codes[0] ?? "")).owner).toEqual(first.owner);
  });

  it("cancels the old recovery codes when it makes a new set", async () => {
    const { service, create, held } = setup;
    const first = await create("passkey-a");
    const other = await create("passkey-b");
    const renewed = await service.newCodes(await held(first.token));
    expect(renewed).toHaveLength(8);
    for (const code of renewed) expect(code).toMatch(CODE);
    await expect(service.loginWithCode(first.codes[0] ?? "")).rejects.toThrow(RecoveryCodeError);
    expect((await service.loginWithCode(renewed[0] ?? "")).owner).toEqual(first.owner);
    expect((await service.loginWithCode(other.codes[0] ?? "")).owner).toEqual(other.owner);
  });

  it("shows an owner their passkeys and how many recovery codes still work", async () => {
    const { service, create, attach, passTime } = setup;
    const { owner, codes } = await create("passkey-a");
    await create("passkey-other");
    passTime(DAY);
    await attach(owner.id, "passkey-b");
    await service.loginWithCode(codes[0] ?? "");
    expect(await service.access(owner.id)).toEqual({
      passkeys: [
        { id: "passkey-a", created: NOON, label: "" },
        { id: "passkey-b", created: new Date(NOON.getTime() + DAY), label: "" },
      ],
      codes: 7,
      nickname: null,
      namesViewLinks: false,
    });
  });

  it("shows an owner that they may name view links", async () => {
    const { service, store, create } = setup;
    const { owner } = await create("passkey-a");
    store.profile.mockResolvedValue({ nickname: null, namesViewLinks: true });
    expect((await service.access(owner.id)).namesViewLinks).toBe(true);
    expect(store.profile).toHaveBeenLastCalledWith(owner.id);
  });

  it("keeps a nickname in small letters without the spaces around it, and takes it away for the empty text", async () => {
    const { service, create, store } = setup;
    const { owner } = await create("passkey-a");
    await service.setNickname(owner.id, "  Calm-Otter-7 ");
    expect(store.setNickname).toHaveBeenLastCalledWith(owner.id, "calm-otter-7");
    expect((await service.access(owner.id)).nickname).toBe("calm-otter-7");

    await service.setNickname(owner.id, "   ");
    expect(store.setNickname).toHaveBeenLastCalledWith(owner.id, null);
    expect((await service.access(owner.id)).nickname).toBeNull();
  });

  it.each(["ab", "a".repeat(41), "-abc", "abc-", "a_b", "żółw", "a b"])(
    "refuses the nickname %j for its shape",
    async (nickname) => {
      const { service, create, store } = setup;
      const { owner } = await create("passkey-a");
      const refusal = service.setNickname(owner.id, nickname);
      await expect(refusal).rejects.toThrow(
        new NicknameError(
          "A nickname has 3 to 40 characters: the letters a to z, digits and hyphens. It starts and ends with a letter or a digit.",
        ),
      );
      await expect(refusal).rejects.toBeInstanceOf(NicknameError);
      expect(store.setNickname).not.toHaveBeenCalled();
    },
  );

  it("refuses a reserved nickname, in any case of its letters", async () => {
    const { service, create, store } = setup;
    const { owner } = await create("passkey-a");
    const refusal = service.setNickname(owner.id, "Admin");
    await expect(refusal).rejects.toThrow(
      new NicknameError("This nickname is reserved. Choose another one."),
    );
    await expect(refusal).rejects.toBeInstanceOf(NicknameError);
    expect(store.setNickname).not.toHaveBeenCalled();
  });

  it("refuses the nickname of another owner, and lets an owner set their own again", async () => {
    const { service, create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    await service.setNickname(first.owner.id, "calm-otter-7");
    const refusal = service.setNickname(second.owner.id, "CALM-otter-7");
    await expect(refusal).rejects.toThrow(
      new NicknameError("Another person has this nickname. Choose another one."),
    );
    await expect(refusal).rejects.toBeInstanceOf(NicknameError);
    expect((await service.access(second.owner.id)).nickname).toBeNull();
    await expect(service.setNickname(first.owner.id, "calm-otter-7")).resolves.toBeUndefined();
  });

  it("keeps the label of a passkey without control characters or the spaces around it, cut to 50 letters", async () => {
    const { service, create, attach } = setup;
    const long = "x".repeat(51);
    const { owner } = await create("passkey-a", ADDRESS, " \n My\0 phone\u007F ");
    await attach(owner.id, "passkey-b", ` ${long} `);
    const labels = async () => (await service.access(owner.id)).passkeys.map(({ label }) => label);
    expect(await labels()).toEqual(["My phone", "x".repeat(50)]);

    await service.labelPasskey(owner.id, "passkey-a", ` ${long} `);
    await service.labelPasskey(owner.id, "passkey-b", "   ");
    expect(await labels()).toEqual(["x".repeat(50), ""]);
  });

  it("changes no label of a passkey of another owner", async () => {
    const { service, create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b", ADDRESS, "Mine");
    await service.labelPasskey(first.owner.id, "passkey-b", "Stolen");
    expect((await service.access(second.owner.id)).passkeys[0]?.label).toBe("Mine");
  });

  it("starts one more passkey for an owner with a prompt that leaves out the passkeys they have", async () => {
    const { service, store, passkeys, create, passTime } = setup;
    const { owner } = await create("passkey-a");
    passkeys.creationPrompt.mockClear();
    store.saveChallenge.mockClear();
    passTime(DAY);
    expect(await service.beginPasskey(freshLogin(owner.id))).toEqual({ prompt: 2 });
    expect(passkeys.creationPrompt).toHaveBeenCalledExactlyOnceWith(
      owner.id,
      "Technologia 2026-12-23",
      ["passkey-a"],
    );
    expect(store.saveChallenge).toHaveBeenCalledExactlyOnceWith(
      "challenge-2",
      owner.id,
      new Date(NOON.getTime() + DAY + 5 * MINUTE),
    );
  });

  it("logs an owner in with a passkey they attached", async () => {
    const { service, store, passkeys, create, attach } = setup;
    const { owner } = await create("passkey-a");
    await attach(owner.id, "passkey-b");
    expect(passkeys.verifyCreation).toHaveBeenLastCalledWith(
      { challenge: "challenge-2", credentialId: "passkey-b" },
      "challenge-2",
    );
    expect(store.addPasskey).toHaveBeenCalledExactlyOnceWith(
      { credentialId: "passkey-b", publicKey: "key", counter: 0, ownerId: owner.id, label: "" },
      NOON,
    );
    await service.beginLogin(ADDRESS);
    const login = await service.finishLogin({
      challenge: "challenge-3",
      credentialId: "passkey-b",
    });
    expect(login.owner).toEqual(owner);
  });

  it("refuses a new passkey that has an owner already", async () => {
    const { store, create, attach } = setup;
    const { owner } = await create("passkey-a");
    store.addPasskey.mockResolvedValueOnce("taken");
    await expect(attach(owner.id, "passkey-b")).rejects.toThrow(
      new PasskeyError("This passkey is in use already. Make a new one."),
    );
  });

  it("attaches no passkey for the challenge of another owner, of a login or of nobody", async () => {
    const { service, store, passkeys, create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    passkeys.verifyCreation.mockClear();
    await service.beginPasskey(freshLogin(second.owner.id));
    await service.beginLogin(ADDRESS);
    await Promise.all(
      ["challenge-3", "challenge-4", "unknown"].map((challenge) =>
        expect(
          service.finishPasskey(first.owner.id, { challenge, credentialId: "passkey-c" }, ""),
        ).rejects.toThrow(new PasskeyError("The passkey prompt ended. Start again.")),
      ),
    );
    expect(passkeys.verifyCreation).not.toHaveBeenCalled();
    expect(store.addPasskey).not.toHaveBeenCalled();
  });

  it("attaches no passkey once the challenge ended", async () => {
    const { service, store, create, passTime } = setup;
    const { owner } = await create("passkey-a");
    await service.beginPasskey(freshLogin(owner.id));
    passTime(5 * MINUTE);
    await expect(
      service.finishPasskey(owner.id, { challenge: "challenge-2", credentialId: "passkey-b" }, ""),
    ).rejects.toThrow(PasskeyError);
    expect(store.addPasskey).not.toHaveBeenCalled();
  });

  it("removes a passkey of an owner who has another one", async () => {
    const { service, create, attach, held } = setup;
    const { owner, token } = await create("passkey-a");
    await attach(owner.id, "passkey-b");
    await service.removePasskey(await held(token), "passkey-a");
    expect((await service.access(owner.id)).passkeys).toEqual([
      { id: "passkey-b", created: NOON, label: "" },
    ]);
  });

  it("keeps the last passkey of an owner", async () => {
    const { service, create, held } = setup;
    const { owner, token } = await create("passkey-a");
    await expect(service.removePasskey(await held(token), "passkey-a")).rejects.toThrow(
      new LastPasskeyError("This is your only passkey. Add another one, then remove this one."),
    );
    expect((await service.access(owner.id)).passkeys).toHaveLength(1);
  });

  it("removes nothing for a passkey that the owner does not have", async () => {
    const { service, create, held } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    await service.removePasskey(await held(first.token), "passkey-b");
    await service.removePasskey(await held(first.token), "unknown");
    expect((await service.access(first.owner.id)).passkeys).toHaveLength(1);
    expect((await service.access(second.owner.id)).passkeys).toHaveLength(1);
  });

  it("keeps the hash of a login token and not the token", async () => {
    const { store, create } = setup;
    const login = await create("passkey-a");
    expect(store.saveLogin).toHaveBeenCalledExactlyOnceWith(
      { tokenHash: expect.stringMatching(HASH), expires: login.expires, started: NOON },
      login.owner.id,
      null,
    );
    expect(store.saveLogin.mock.calls[0]?.[0].tokenHash).not.toBe(login.token);
  });

  it("gives every login a token of its own", async () => {
    const { create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    expect(first.token).not.toBe(second.token);
    expect(first.owner.id).not.toBe(second.owner.id);
  });

  it("creates no owner for a challenge it did not give", async () => {
    const { service, store, passkeys } = setup;
    const response = { challenge: "unknown", credentialId: "passkey-a" };
    await expect(service.finishCreation(ADDRESS, response, "")).rejects.toThrow(
      new PasskeyError("The passkey prompt ended. Start again."),
    );
    expect(passkeys.verifyCreation).not.toHaveBeenCalled();
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("creates no owner for the challenge of a login", async () => {
    const { service, store } = setup;
    await service.beginLogin(ADDRESS);
    const response = { challenge: "challenge-1", credentialId: "passkey-a" };
    await expect(service.finishCreation(ADDRESS, response, "")).rejects.toThrow(PasskeyError);
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("creates no owner once the challenge ended", async () => {
    const { service, store, passTime } = setup;
    await service.beginCreation(ADDRESS);
    passTime(5 * MINUTE);
    const response = { challenge: "challenge-1", credentialId: "passkey-a" };
    await expect(service.finishCreation(ADDRESS, response, "")).rejects.toThrow(PasskeyError);
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("creates one owner for one challenge", async () => {
    const { service, store, create } = setup;
    await create("passkey-a");
    const response = { challenge: "challenge-1", credentialId: "passkey-b" };
    await expect(service.finishCreation(ADDRESS, response, "")).rejects.toThrow(PasskeyError);
    expect(store.createOwner).toHaveBeenCalledOnce();
  });

  it("creates no owner for a response it cannot read", async () => {
    const { service, store } = setup;
    await expect(service.finishCreation(ADDRESS, null, "")).rejects.toThrow(PasskeyError);
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("lets one address create five owners in an hour and no more", async () => {
    const { service, store, passkeys, create, creations } = setup;
    creations.push(...Array.from({ length: 4 }, () => ({ address: ADDRESS, at: NOON })));
    await create("passkey-e");
    const refusal = new TooManyRequestsError(
      "Too many people signed up from this network. Try again in an hour.",
    );

    await expect(service.beginCreation(ADDRESS)).rejects.toThrow(refusal);
    expect(passkeys.creationPrompt).toHaveBeenCalledOnce();
    expect(store.saveChallenge).toHaveBeenCalledOnce();
    await expect(service.beginCreation("203.0.113.2")).resolves.toEqual({ prompt: 2 });
  });

  it("refuses a creation that ends after the address reached the limit, and logs nobody in", async () => {
    const { service, store, creations } = setup;
    await service.beginCreation(ADDRESS);
    creations.push(...Array.from({ length: 5 }, () => ({ address: ADDRESS, at: NOON })));
    const response = { challenge: "challenge-1", credentialId: "passkey-f" };
    await expect(service.finishCreation(ADDRESS, response, "")).rejects.toThrow(
      new TooManyRequestsError(
        "Too many people signed up from this network. Try again in an hour.",
      ),
    );
    expect(store.saveLogin).not.toHaveBeenCalled();
  });

  it("counts the creations of the last hour only", async () => {
    const { service, store, create, creations, passTime } = setup;
    creations.push(...Array.from({ length: 5 }, () => ({ address: ADDRESS, at: NOON })));
    passTime(HOUR);
    await expect(service.beginCreation(ADDRESS)).rejects.toThrow(TooManyRequestsError);
    expect(store.creationsSince).toHaveBeenLastCalledWith(ADDRESS, NOON);
    passTime(1);
    await expect(create("passkey-f")).resolves.toMatchObject({ owner: { id: expect.any(String) } });
  });

  it("starts 30 prompts for one address in a minute and stores nothing for the next", async () => {
    const { service, store, passTime } = setup;
    await Promise.all(
      Array.from({ length: 15 }, async () => {
        await service.beginCreation(ADDRESS);
        await service.beginLogin(ADDRESS);
      }),
    );
    // One millisecond before the minute ends.
    passTime(MINUTE - 1);
    const refusal = new TooManyRequestsError(
      "Too many passkey prompts from your network. Try again in a minute.",
    );
    await expect(service.beginLogin(ADDRESS)).rejects.toThrow(refusal);
    await expect(service.beginCreation(ADDRESS)).rejects.toThrow(refusal);
    expect(store.saveChallenge).toHaveBeenCalledTimes(30);
    expect(store.prune).toHaveBeenCalledTimes(30);
    expect(store.creationsSince).toHaveBeenCalledTimes(15);
    await expect(service.beginLogin("203.0.113.2")).resolves.toEqual({ prompt: 31 });
  });

  it("starts a login with the options and a challenge that creates no owner", async () => {
    const { service, store, passkeys } = setup;
    expect(await service.beginLogin(ADDRESS)).toEqual({ prompt: 1 });
    expect(passkeys.loginPrompt).toHaveBeenCalledExactlyOnceWith();
    expect(store.saveChallenge).toHaveBeenCalledExactlyOnceWith(
      "challenge-1",
      null,
      new Date(NOON.getTime() + 5 * MINUTE),
    );
  });

  it("logs in the owner of a passkey and saves the new counter", async () => {
    const { service, store, passkeys, create } = setup;
    const { owner } = await create("passkey-a");
    await service.beginLogin(ADDRESS);
    const response = { challenge: "challenge-2", credentialId: "passkey-a" };
    const login = await service.finishLogin(response);

    expect(passkeys.verifyLogin).toHaveBeenCalledExactlyOnceWith(response, "challenge-2", {
      credentialId: "passkey-a",
      publicKey: "key",
      counter: 0,
      ownerId: owner.id,
      label: "",
    });
    expect(store.saveCounter).toHaveBeenCalledExactlyOnceWith("passkey-a", 8);
    expect(login).toMatchObject({ owner, expires: new Date(NOON.getTime() + 30 * DAY) });
    expect((await service.heldLogin(login.token))?.owner).toEqual(owner);
  });

  it("logs nobody in for a challenge it did not give", async () => {
    const { service, store, passkeys, create } = setup;
    await create("passkey-a");
    const response = { challenge: "unknown", credentialId: "passkey-a" };
    await expect(service.finishLogin(response)).rejects.toThrow(
      new PasskeyError("The passkey prompt ended. Start again."),
    );
    expect(passkeys.verifyLogin).not.toHaveBeenCalled();
    expect(store.saveLogin).toHaveBeenCalledOnce();
  });

  it("logs nobody in once the challenge ended", async () => {
    const { service, create, passTime } = setup;
    await create("passkey-a");
    await service.beginLogin(ADDRESS);
    passTime(5 * MINUTE);
    const response = { challenge: "challenge-2", credentialId: "passkey-a" };
    await expect(service.finishLogin(response)).rejects.toThrow(PasskeyError);
  });

  it("logs nobody in with a passkey that no owner has", async () => {
    const { service, store, passkeys } = setup;
    await service.beginLogin(ADDRESS);
    const response = { challenge: "challenge-1", credentialId: "passkey-a" };
    await expect(service.finishLogin(response)).rejects.toThrow(
      new PasskeyError("Nobody signed up with this passkey. Sign up first."),
    );
    expect(passkeys.verifyLogin).not.toHaveBeenCalled();
    expect(store.saveLogin).not.toHaveBeenCalled();
  });

  it("logs nobody in when the passkey check fails", async () => {
    const { service, store, passkeys, create } = setup;
    await create("passkey-a");
    await service.beginLogin(ADDRESS);
    passkeys.verifyLogin.mockRejectedValueOnce(new PasskeyError("bad"));
    const response = { challenge: "challenge-2", credentialId: "passkey-a" };
    await expect(service.finishLogin(response)).rejects.toThrow(PasskeyError);
    expect(store.saveCounter).not.toHaveBeenCalled();
    expect(store.saveLogin).toHaveBeenCalledOnce();
  });

  it("knows no owner for an unknown token", async () => {
    expect(await setup.service.heldLogin("unknown")).toBeNull();
  });

  it("knows no owner once the login ended", async () => {
    const { service, create, passTime } = setup;
    const login = await create("passkey-a");
    passTime(30 * DAY - 1);
    expect((await service.heldLogin(login.token))?.owner).toEqual(login.owner);
    passTime(1);
    expect(await service.heldLogin(login.token)).toBeNull();
  });

  it("ends one login on logout", async () => {
    const { service, create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    await service.logout(first.token);
    expect(await service.heldLogin(first.token)).toBeNull();
    expect((await service.heldLogin(second.token))?.owner).toEqual(second.owner);
  });

  it("takes a login as fresh for ten minutes, by passkey or by recovery code", async () => {
    const { service, create, passTime } = setup;
    const created = await create("passkey-a");
    passTime(MINUTE);
    const recovered = await service.loginWithCode(created.codes[0] ?? "");
    passTime(9 * MINUTE);
    expect(await service.heldLogin(created.token)).toMatchObject({
      owner: created.owner,
      fresh: true,
    });
    passTime(1);
    expect(await service.heldLogin(created.token)).toMatchObject({
      owner: created.owner,
      fresh: false,
    });
    passTime(MINUTE - 1);
    expect((await service.heldLogin(recovered.token))?.fresh).toBe(true);
    passTime(1);
    expect((await service.heldLogin(recovered.token))?.fresh).toBe(false);
  });

  it("ends every other login of one owner", async () => {
    const { service, create, held } = setup;
    const first = await create("passkey-a");
    const other = await create("passkey-b");
    const second = await service.loginWithCode(first.codes[0] ?? "");
    const third = await service.loginWithCode(first.codes[1] ?? "");
    await service.endOtherLogins(await held(second.token));
    expect(await service.heldLogin(first.token)).toBeNull();
    expect(await service.heldLogin(third.token)).toBeNull();
    expect((await service.heldLogin(second.token))?.owner).toEqual(first.owner);
    expect((await service.heldLogin(other.token))?.owner).toEqual(other.owner);
  });

  it("ends the other logins of the owner when it makes new recovery codes", async () => {
    const { service, create, held } = setup;
    const first = await create("passkey-a");
    const second = await service.loginWithCode(first.codes[0] ?? "");
    await service.newCodes(await held(second.token));
    expect(await service.heldLogin(first.token)).toBeNull();
    expect((await service.heldLogin(second.token))?.owner).toEqual(first.owner);
  });

  it("ends the other logins of the owner when it removes a passkey, and none when it removes nothing", async () => {
    const { service, create, attach, held } = setup;
    const first = await create("passkey-a");
    const second = await service.loginWithCode(first.codes[0] ?? "");
    await service.removePasskey(await held(second.token), "unknown");
    await expect(service.removePasskey(await held(second.token), "passkey-a")).rejects.toThrow(
      LastPasskeyError,
    );
    expect((await service.heldLogin(first.token))?.owner).toEqual(first.owner);
    await attach(first.owner.id, "passkey-b");
    await service.removePasskey(await held(second.token), "passkey-a");
    expect(await service.heldLogin(first.token)).toBeNull();
    expect((await service.heldLogin(second.token))?.owner).toEqual(first.owner);
  });

  it("ends the login that the browser held as it saves the new one, for each way to log in", async () => {
    const { service, create } = setup;
    const first = await create("passkey-a");
    const recovered = await service.loginWithCode(first.codes[0] ?? "", first.token);
    expect(await service.heldLogin(first.token)).toBeNull();

    await service.beginLogin(ADDRESS);
    const passkeyLogin = await service.finishLogin(
      { challenge: "challenge-2", credentialId: "passkey-a" },
      recovered.token,
    );
    expect(await service.heldLogin(recovered.token)).toBeNull();

    await service.beginCreation(ADDRESS);
    const response = { challenge: "challenge-3", credentialId: "passkey-b" };
    await service.finishCreation(ADDRESS, response, "", passkeyLogin.token);
    expect(await service.heldLogin(passkeyLogin.token)).toBeNull();
  });

  it("refuses a change of the passkeys or the recovery codes from a stale login", async () => {
    const { service, store, create, held, passTime } = setup;
    const { token } = await create("passkey-a");
    passTime(10 * MINUTE + 1);
    const stale = await held(token);
    await Promise.all(
      [
        service.beginPasskey(stale),
        service.removePasskey(stale, "passkey-a"),
        service.newCodes(stale),
      ].map((change) => expect(change).rejects.toThrow(StaleLoginError)),
    );
    expect(store.deletePasskey).not.toHaveBeenCalled();
    expect(store.replaceCodes).not.toHaveBeenCalled();
    await service.endOtherLogins(stale);
    expect(store.deleteOtherLogins).toHaveBeenCalledOnce();
  });

  it("reads the clock when none is given", async () => {
    const { store, passkeys } = setup;
    const before = Date.now();
    await new OwnerService(store, passkeys).beginLogin(ADDRESS);
    const [now] = store.prune.mock.calls[0] ?? [];
    expect(now?.getTime()).toBeGreaterThanOrEqual(before);
    expect(now?.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
