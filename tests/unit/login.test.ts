import { expect, it, vi } from "vitest";

import { LoginService } from "../../src/mills/login";
import { PasskeyError, type OwnerDTO, type OwnerGatewayProtocol } from "../../src/pacts";

const OWNER: OwnerDTO = { id: "owner-1" };

/** A login service whose first question to the save service was answered. */
async function setupLogin(current: () => Promise<OwnerDTO | null> = async () => null) {
  const gateway = {
    current: vi.fn<OwnerGatewayProtocol["current"]>(current),
    create: vi.fn<OwnerGatewayProtocol["create"]>(async () => OWNER),
    login: vi.fn<OwnerGatewayProtocol["login"]>(async () => OWNER),
    logout: vi.fn<OwnerGatewayProtocol["logout"]>(async () => {}),
  };
  const service = new LoginService(gateway);
  const listener = vi.fn<() => void>();
  const leave = service.subscribe(listener);
  await vi.waitFor(() => expect(gateway.current).toHaveBeenCalled());
  await Promise.resolve();
  return { service, gateway, listener, leave };
}

it("offers no login before the save service answers", () => {
  const service = new LoginService({
    current: () => new Promise(() => {}),
    create: async () => OWNER,
    login: async () => OWNER,
    logout: async () => {},
  });
  expect(service.state()).toEqual({ available: false, owner: null });
});

it("offers no login when no save service answers", async () => {
  const { service, listener } = await setupLogin(async () => {
    throw new Error("404");
  });
  expect(service.state()).toEqual({ available: false, owner: null });
  expect(listener).not.toHaveBeenCalled();
});

it("offers a login when the save service knows nobody", async () => {
  const { service, listener } = await setupLogin();
  expect(service.state()).toEqual({ available: true, owner: null });
  expect(listener).toHaveBeenCalledOnce();
});

it("shows the owner that the save service still knows", async () => {
  const { service } = await setupLogin(async () => OWNER);
  expect(service.state()).toEqual({ available: true, owner: OWNER });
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
  await service[action]();
  expect(gateway[action]).toHaveBeenCalledOnce();
  expect(service.state()).toEqual({ available: true, owner: OWNER });
  expect(listener).toHaveBeenCalledTimes(2);
});

it.each(["create", "login"] as const)(
  "changes nothing when the person cancels %s",
  async (action) => {
    const { service, gateway, listener } = await setupLogin();
    const before = service.state();
    gateway[action].mockResolvedValueOnce(null);
    await service[action]();
    expect(service.state()).toBe(before);
    expect(listener).toHaveBeenCalledOnce();
  },
);

it.each(["create", "login"] as const)("passes on a refusal of %s", async (action) => {
  const { service, gateway } = await setupLogin();
  gateway[action].mockRejectedValueOnce(new PasskeyError("refused"));
  await expect(service[action]()).rejects.toThrow(new PasskeyError("refused"));
  expect(service.state()).toEqual({ available: true, owner: null });
});

it("shows nobody after logout", async () => {
  const { service, gateway, listener } = await setupLogin(async () => OWNER);
  await service.logout();
  expect(gateway.logout).toHaveBeenCalledOnce();
  expect(service.state()).toEqual({ available: true, owner: null });
  expect(listener).toHaveBeenCalledTimes(2);
});

it("stops telling a listener that left", async () => {
  const { service, listener, leave } = await setupLogin();
  leave();
  await service.login();
  expect(listener).toHaveBeenCalledOnce();
});
