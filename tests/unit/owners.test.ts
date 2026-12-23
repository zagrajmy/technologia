import { beforeEach, describe, expect, it, vi } from "vitest";

import { clientAddress, OwnerService } from "../../src/mills/owners";
import {
  PasskeyError,
  TooManyOwnersError,
  type Id,
  type OwnerStoreProtocol,
  type PasskeyDTO,
  type PasskeyPortProtocol,
} from "../../src/pacts";

describe("clientAddress", () => {
  it("is the address of the connection when no proxy stands in front", () => {
    expect(clientAddress("198.51.100.7", "203.0.113.1", 0)).toBe("198.51.100.7");
  });

  it("is the address the last proxy heard from", () => {
    expect(clientAddress("10.0.0.1", "203.0.113.1", 1)).toBe("203.0.113.1");
    expect(clientAddress("10.0.0.1", "192.0.2.9, 203.0.113.1", 1)).toBe("203.0.113.1");
  });

  it("skips the address of each proxy behind the first", () => {
    expect(clientAddress("10.0.0.1", "192.0.2.9,  203.0.113.1 , 10.0.0.2", 2)).toBe("203.0.113.1");
  });

  it("is the address of the connection when a proxy named no address", () => {
    expect(clientAddress("10.0.0.1", undefined, 1)).toBe("10.0.0.1");
    expect(clientAddress("10.0.0.1", "203.0.113.1", 2)).toBe("10.0.0.1");
  });
});

const NOON = new Date("2026-12-22T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ADDRESS = "203.0.113.1";
const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/;

function setupOwners() {
  let now = NOON;
  const challenges = new Map<string, { ownerId: Id | null; expires: Date }>();
  const logins = new Map<string, { ownerId: Id; expires: Date }>();
  const stored = new Map<string, PasskeyDTO>();
  const creations: Array<{ address: string; at: Date }> = [];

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
    creationsSince: vi.fn<OwnerStoreProtocol["creationsSince"]>(
      async (address, since) =>
        creations.filter((made) => made.address === address && made.at >= since).length,
    ),
    createOwner: vi.fn<OwnerStoreProtocol["createOwner"]>(async (passkey, address, at) => {
      stored.set(passkey.credentialId, passkey);
      creations.push({ address, at });
    }),
    passkey: vi.fn<OwnerStoreProtocol["passkey"]>(
      async (credentialId) => stored.get(credentialId) ?? null,
    ),
    saveCounter: vi.fn<OwnerStoreProtocol["saveCounter"]>(async () => {}),
    saveLogin: vi.fn<OwnerStoreProtocol["saveLogin"]>(async (tokenHash, ownerId, expires) => {
      logins.set(tokenHash, { ownerId, expires });
    }),
    loginOwner: vi.fn<OwnerStoreProtocol["loginOwner"]>(async (tokenHash, at) => {
      const login = logins.get(tokenHash);
      return login && login.expires > at ? login.ownerId : null;
    }),
    deleteLogin: vi.fn<OwnerStoreProtocol["deleteLogin"]>(async (tokenHash) => {
      logins.delete(tokenHash);
    }),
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
  const create = async (credentialId: string, address = ADDRESS) => {
    await service.beginCreation(address);
    return service.finishCreation(address, { challenge: `challenge-${prompts}`, credentialId });
  };
  return {
    service,
    store,
    passkeys,
    create,
    creations,
    passTime: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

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
    await service.beginLogin();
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
      { credentialId: "passkey-a", publicKey: "key", counter: 0, ownerId },
      ADDRESS,
      NOON,
    );
    expect(login).toEqual({
      owner: { id: ownerId },
      token: expect.stringMatching(/^[\da-f-]{72}$/),
      expires: new Date(NOON.getTime() + 30 * DAY),
    });
    expect(await service.owner(login.token)).toEqual({ id: ownerId });
  });

  it("keeps the hash of a login token and not the token", async () => {
    const { store, create } = setup;
    const login = await create("passkey-a");
    expect(store.saveLogin).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^[\da-f]{64}$/),
      login.owner.id,
      login.expires,
    );
    expect(store.saveLogin.mock.calls[0]?.[0]).not.toBe(login.token);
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
    await expect(service.finishCreation(ADDRESS, response)).rejects.toThrow(
      new PasskeyError("The passkey prompt ended. Start again."),
    );
    expect(passkeys.verifyCreation).not.toHaveBeenCalled();
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("creates no owner for the challenge of a login", async () => {
    const { service, store } = setup;
    await service.beginLogin();
    const response = { challenge: "challenge-1", credentialId: "passkey-a" };
    await expect(service.finishCreation(ADDRESS, response)).rejects.toThrow(PasskeyError);
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("creates no owner once the challenge ended", async () => {
    const { service, store, passTime } = setup;
    await service.beginCreation(ADDRESS);
    passTime(5 * MINUTE);
    const response = { challenge: "challenge-1", credentialId: "passkey-a" };
    await expect(service.finishCreation(ADDRESS, response)).rejects.toThrow(PasskeyError);
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("creates one owner for one challenge", async () => {
    const { service, store, create } = setup;
    await create("passkey-a");
    const response = { challenge: "challenge-1", credentialId: "passkey-b" };
    await expect(service.finishCreation(ADDRESS, response)).rejects.toThrow(PasskeyError);
    expect(store.createOwner).toHaveBeenCalledOnce();
  });

  it("creates no owner for a response it cannot read", async () => {
    const { service, store } = setup;
    await expect(service.finishCreation(ADDRESS, null)).rejects.toThrow(PasskeyError);
    expect(store.createOwner).not.toHaveBeenCalled();
  });

  it("lets one address create five owners in an hour and no more", async () => {
    const { service, store, passkeys, create, creations } = setup;
    creations.push(...Array.from({ length: 4 }, () => ({ address: ADDRESS, at: NOON })));
    await create("passkey-e");
    const refusal = new TooManyOwnersError(
      "Too many people signed up from this network. Try again in an hour.",
    );

    await expect(service.beginCreation(ADDRESS)).rejects.toThrow(refusal);
    expect(passkeys.creationPrompt).toHaveBeenCalledOnce();
    expect(store.saveChallenge).toHaveBeenCalledOnce();
    await expect(service.beginCreation("203.0.113.2")).resolves.toEqual({ prompt: 2 });
  });

  it("refuses a creation that ends after the address reached the limit", async () => {
    const { service, store, creations } = setup;
    await service.beginCreation(ADDRESS);
    creations.push(...Array.from({ length: 5 }, () => ({ address: ADDRESS, at: NOON })));
    const response = { challenge: "challenge-1", credentialId: "passkey-f" };
    await expect(service.finishCreation(ADDRESS, response)).rejects.toThrow(TooManyOwnersError);
    expect(store.createOwner).not.toHaveBeenCalled();
    expect(store.takeChallenge).not.toHaveBeenCalled();
  });

  it("counts the creations of the last hour only", async () => {
    const { service, store, create, creations, passTime } = setup;
    creations.push(...Array.from({ length: 5 }, () => ({ address: ADDRESS, at: NOON })));
    passTime(HOUR);
    await expect(service.beginCreation(ADDRESS)).rejects.toThrow(TooManyOwnersError);
    expect(store.creationsSince).toHaveBeenLastCalledWith(ADDRESS, NOON);
    passTime(1);
    await expect(create("passkey-f")).resolves.toMatchObject({ owner: { id: expect.any(String) } });
  });

  it("starts a login with the options and a challenge that creates no owner", async () => {
    const { service, store, passkeys } = setup;
    expect(await service.beginLogin()).toEqual({ prompt: 1 });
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
    await service.beginLogin();
    const response = { challenge: "challenge-2", credentialId: "passkey-a" };
    const login = await service.finishLogin(response);

    expect(passkeys.verifyLogin).toHaveBeenCalledExactlyOnceWith(response, "challenge-2", {
      credentialId: "passkey-a",
      publicKey: "key",
      counter: 0,
      ownerId: owner.id,
    });
    expect(store.saveCounter).toHaveBeenCalledExactlyOnceWith("passkey-a", 8);
    expect(login).toMatchObject({ owner, expires: new Date(NOON.getTime() + 30 * DAY) });
    expect(await service.owner(login.token)).toEqual(owner);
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
    await service.beginLogin();
    passTime(5 * MINUTE);
    const response = { challenge: "challenge-2", credentialId: "passkey-a" };
    await expect(service.finishLogin(response)).rejects.toThrow(PasskeyError);
  });

  it("logs nobody in with a passkey that no owner has", async () => {
    const { service, store, passkeys } = setup;
    await service.beginLogin();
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
    await service.beginLogin();
    passkeys.verifyLogin.mockRejectedValueOnce(new PasskeyError("bad"));
    const response = { challenge: "challenge-2", credentialId: "passkey-a" };
    await expect(service.finishLogin(response)).rejects.toThrow(PasskeyError);
    expect(store.saveCounter).not.toHaveBeenCalled();
    expect(store.saveLogin).toHaveBeenCalledOnce();
  });

  it("knows no owner for an unknown token", async () => {
    expect(await setup.service.owner("unknown")).toBeNull();
  });

  it("knows no owner once the login ended", async () => {
    const { service, create, passTime } = setup;
    const login = await create("passkey-a");
    passTime(30 * DAY - 1);
    expect(await service.owner(login.token)).toEqual(login.owner);
    passTime(1);
    expect(await service.owner(login.token)).toBeNull();
  });

  it("ends one login on logout", async () => {
    const { service, create } = setup;
    const first = await create("passkey-a");
    const second = await create("passkey-b");
    await service.logout(first.token);
    expect(await service.owner(first.token)).toBeNull();
    expect(await service.owner(second.token)).toEqual(second.owner);
  });

  it("reads the clock when none is given", async () => {
    const { store, passkeys } = setup;
    const before = Date.now();
    await new OwnerService(store, passkeys).beginLogin();
    const [now] = store.prune.mock.calls[0] ?? [];
    expect(now?.getTime()).toBeGreaterThanOrEqual(before);
    expect(now?.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
