import { expect, it, vi } from "vitest";

import { LoginService } from "../../src/mills/login";
import {
  PasskeyError,
  RecoveryCodeError,
  type OwnerAccessDTO,
  type OwnerDTO,
  type OwnerGatewayProtocol,
} from "../../src/pacts/owners";

const OWNER: OwnerDTO = { id: "owner-1" };
const CODES = ["code-1", "code-2"];
const ACCESS: OwnerAccessDTO = {
  passkeys: [{ id: "passkey-a", created: new Date("2026-12-22T12:00:00Z"), label: "Phone" }],
  codes: 2,
  nickname: "calm-otter-7",
  namesViewLinks: false,
};

/** A login service whose first question to the save service was answered. */
async function setupLogin(current: () => Promise<OwnerDTO | null> = async () => null) {
  const gateway = {
    current: vi.fn<OwnerGatewayProtocol["current"]>(current),
    create: vi.fn<OwnerGatewayProtocol["create"]>(async () => ({ owner: OWNER, codes: CODES })),
    login: vi.fn<OwnerGatewayProtocol["login"]>(async () => OWNER),
    recover: vi.fn<OwnerGatewayProtocol["recover"]>(async () => OWNER),
    logout: vi.fn<OwnerGatewayProtocol["logout"]>(async () => {}),
    access: vi.fn<OwnerGatewayProtocol["access"]>(async () => ACCESS),
    addPasskey: vi.fn<OwnerGatewayProtocol["addPasskey"]>(async () => true),
    labelPasskey: vi.fn<OwnerGatewayProtocol["labelPasskey"]>(async () => {}),
    removePasskey: vi.fn<OwnerGatewayProtocol["removePasskey"]>(async () => {}),
    newCodes: vi.fn<OwnerGatewayProtocol["newCodes"]>(async () => CODES),
    setNickname: vi.fn<OwnerGatewayProtocol["setNickname"]>(async () => {}),
  };
  const service = new LoginService(gateway);
  const listener = vi.fn<() => void>();
  const leave = service.subscribe(listener);
  await vi.waitFor(() => expect(gateway.current).toHaveBeenCalled());
  await Promise.resolve();
  return { service, gateway, listener, leave };
}

it("offers no login before the save service answers", async () => {
  const { gateway } = await setupLogin();
  gateway.current.mockReturnValueOnce(new Promise(() => {}));
  expect(new LoginService(gateway).state()).toEqual(null);
});

it("offers no login when no save service answers", async () => {
  const { service, listener } = await setupLogin(async () => {
    throw new Error("404");
  });
  expect(service.state()).toEqual(null);
  expect(listener).not.toHaveBeenCalled();
});

it("offers a login when the save service knows nobody", async () => {
  const { service, listener } = await setupLogin();
  expect(service.state()).toEqual({ owner: null });
  expect(listener).toHaveBeenCalledOnce();
});

it("shows the owner that the save service still knows", async () => {
  const { service } = await setupLogin(async () => OWNER);
  expect(service.state()).toEqual({ owner: OWNER });
});

it("gives the same state until the login changes", async () => {
  const { service } = await setupLogin();
  const before = service.state();
  expect(service.state()).toBe(before);
  await service.login();
  expect(service.state()).not.toBe(before);
});

it.each(["create", "login"] as const)("shows the owner after %s", async (action) => {
  const { service, gateway, listener } = await setupLogin();
  await service[action]("Phone");
  expect(gateway[action]).toHaveBeenCalledOnce();
  expect(service.state()).toEqual({ owner: OWNER });
  expect(listener).toHaveBeenCalledTimes(2);
});

it.each(["create", "login"] as const)(
  "changes nothing when the person cancels %s",
  async (action) => {
    const { service, gateway, listener } = await setupLogin();
    const before = service.state();
    gateway[action].mockResolvedValueOnce(null);
    await service[action]("Phone");
    expect(service.state()).toBe(before);
    expect(listener).toHaveBeenCalledOnce();
  },
);

it.each(["create", "login"] as const)("passes on a refusal of %s", async (action) => {
  const { service, gateway } = await setupLogin();
  gateway[action].mockRejectedValueOnce(new PasskeyError("refused"));
  await expect(service[action]("Phone")).rejects.toThrow(new PasskeyError("refused"));
  expect(service.state()).toEqual({ owner: null });
});

it("gives the recovery codes of a new owner, and none when the person cancels", async () => {
  const { service, gateway } = await setupLogin();
  expect(await service.create("Phone")).toEqual(CODES);
  expect(gateway.create).toHaveBeenCalledExactlyOnceWith("Phone");
  gateway.create.mockResolvedValueOnce(null);
  expect(await service.create("")).toBeNull();
});

it("shows the owner after a login with a recovery code", async () => {
  const { service, gateway, listener } = await setupLogin();
  await service.recover("code-1");
  expect(gateway.recover).toHaveBeenCalledExactlyOnceWith("code-1");
  expect(service.state()).toEqual({ owner: OWNER });
  expect(listener).toHaveBeenCalledTimes(2);
});

it("passes on the refusal of a recovery code", async () => {
  const { service, gateway } = await setupLogin();
  gateway.recover.mockRejectedValueOnce(new RecoveryCodeError("refused"));
  await expect(service.recover("code-1")).rejects.toThrow(new RecoveryCodeError("refused"));
  expect(service.state()).toEqual({ owner: null });
});

it("asks the save service about the passkeys and the recovery codes of the owner", async () => {
  const { service, gateway } = await setupLogin(async () => OWNER);
  expect(await service.access()).toBe(ACCESS);
  expect(await service.addPasskey("Laptop")).toBe(true);
  expect(gateway.addPasskey).toHaveBeenCalledExactlyOnceWith("Laptop");
  gateway.addPasskey.mockResolvedValueOnce(false);
  expect(await service.addPasskey("")).toBe(false);
  await service.labelPasskey("passkey-a", "Key");
  expect(gateway.labelPasskey).toHaveBeenCalledExactlyOnceWith("passkey-a", "Key");
  await service.removePasskey("passkey-a");
  expect(gateway.removePasskey).toHaveBeenCalledExactlyOnceWith("passkey-a");
  expect(await service.newCodes()).toBe(CODES);
  await service.setNickname("Typed");
  expect(gateway.setNickname).toHaveBeenCalledExactlyOnceWith("Typed");
  expect(service.state()).toEqual({ owner: OWNER });
});

it("shows nobody after logout", async () => {
  const { service, gateway, listener } = await setupLogin(async () => OWNER);
  await service.logout();
  expect(gateway.logout).toHaveBeenCalledOnce();
  expect(service.state()).toEqual({ owner: null });
  expect(listener).toHaveBeenCalledTimes(2);
});

it("stops telling a listener that left", async () => {
  const { service, listener, leave } = await setupLogin();
  leave();
  await service.login();
  expect(listener).toHaveBeenCalledOnce();
});
