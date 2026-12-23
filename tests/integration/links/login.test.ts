import { beforeEach, expect, it, vi } from "vitest";

import { HttpOwnerGateway, type PasskeyPromptsProtocol } from "../../../src/links/login/http";
import { PasskeyError, TooManyOwnersError } from "../../../src/pacts";
import { Device } from "../passkeys";
import { startService } from "../service";

let service: Awaited<ReturnType<typeof startService>>;
let request: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(async () => {
  service = await startService();
  request = vi.fn<typeof fetch>(service.request);
});

/** A browser whose prompts one device answers. */
function browser(device = new Device()) {
  const prompts = {
    create: vi.fn<PasskeyPromptsProtocol["create"]>(async ({ optionsJSON }) =>
      device.create(optionsJSON),
    ),
    login: vi.fn<PasskeyPromptsProtocol["login"]>(async ({ optionsJSON }) =>
      device.login(optionsJSON),
    ),
  };
  return { device, prompts, gateway: new HttpOwnerGateway(request, prompts) };
}

/** What the browser throws when the person closes a prompt. */
const closed = () => Object.assign(new Error("closed"), { name: "NotAllowedError" });

it("knows nobody in a browser that never logged in", async () => {
  expect(await browser().gateway.current()).toBeNull();
});

it("creates an owner with a new passkey and stays logged in", async () => {
  const { gateway, prompts } = browser();
  const owner = await gateway.create();
  expect(owner).toEqual({ id: expect.stringMatching(/^[\da-f-]{36}$/) });
  expect(await gateway.current()).toEqual(owner);
  expect(prompts.create).toHaveBeenCalledExactlyOnceWith({
    optionsJSON: expect.objectContaining({ rp: { name: "Technologia", id: "tech.example" } }),
  });
});

it("logs the owner in again with the same passkey", async () => {
  const { gateway } = browser();
  const owner = await gateway.create();
  await gateway.logout();
  expect(await gateway.current()).toBeNull();

  expect(await gateway.login()).toEqual(owner);
  expect(await gateway.current()).toEqual(owner);
});

it("sends a passkey response as JSON", async () => {
  const { gateway, device } = browser();
  await gateway.create();
  expect(request).toHaveBeenNthCalledWith(1, "/api/owners/options", { method: "POST" });
  expect(request).toHaveBeenNthCalledWith(2, "/api/owners", {
    method: "POST",
    body: expect.stringContaining(`"id":"${device.credentialId}"`),
    headers: { "Content-Type": "application/json" },
  });

  await gateway.login();
  expect(request).toHaveBeenNthCalledWith(3, "/api/session/options", { method: "POST" });
  expect(request).toHaveBeenNthCalledWith(4, "/api/session", {
    method: "POST",
    body: expect.stringContaining(`"id":"${device.credentialId}"`),
    headers: { "Content-Type": "application/json" },
  });

  await gateway.current();
  expect(request).toHaveBeenLastCalledWith("/api/session", { method: "GET" });
  await gateway.logout();
  expect(request).toHaveBeenLastCalledWith("/api/session", { method: "DELETE" });
});

it("creates no owner when the person closes the prompt", async () => {
  const { gateway, prompts } = browser();
  prompts.create.mockRejectedValueOnce(closed());
  expect(await gateway.create()).toBeNull();
  expect(request).toHaveBeenCalledOnce();
  expect(await gateway.current()).toBeNull();
});

it("logs nobody in when the person closes the prompt", async () => {
  const { gateway, prompts } = browser();
  await gateway.create();
  await gateway.logout();
  request.mockClear();
  prompts.login.mockRejectedValueOnce(closed());
  expect(await gateway.login()).toBeNull();
  expect(request).toHaveBeenCalledOnce();
  expect(await gateway.current()).toBeNull();
});

it("passes on another failure of a prompt", async () => {
  const { gateway, prompts } = browser();
  prompts.create.mockRejectedValueOnce(new TypeError("broken"));
  await expect(gateway.create()).rejects.toThrow(new TypeError("broken"));
  prompts.login.mockRejectedValueOnce("broken");
  await expect(gateway.login()).rejects.toBe("broken");
});

it("refuses a login with a passkey that no owner has", async () => {
  const refusal = browser().gateway.login();
  await expect(refusal).rejects.toThrow(
    new PasskeyError("Nobody signed up with this passkey. Sign up first."),
  );
  await expect(refusal).rejects.toBeInstanceOf(PasskeyError);
});

it("refuses the sixth owner from one address in an hour", async () => {
  await Promise.all(Array.from({ length: 5 }, () => browser().gateway.create()));
  const refusal = browser().gateway.create();
  await expect(refusal).rejects.toThrow(
    new TooManyOwnersError("Too many people signed up from this network. Try again in an hour."),
  );
  await expect(refusal).rejects.toBeInstanceOf(TooManyOwnersError);

  service.visitor.address = "203.0.113.2";
  expect(await browser().gateway.create()).not.toBeNull();
});

/** A static host answers an unknown path with a page. */
const missingPage = async () => new Response("<!doctype html>", { status: 404 });

it("fails when no save service answers", async () => {
  const gateway = new HttpOwnerGateway(missingPage);
  const failure = gateway.current();
  await expect(failure).rejects.toThrow(new Error("The save service answered 404."));
  await expect(failure).rejects.not.toBeInstanceOf(PasskeyError);
  await expect(
    new HttpOwnerGateway(async () => new Response("<!doctype html>")).current(),
  ).rejects.toThrow(SyntaxError);
});

it("fails on an answer that is not the one it asked for", async () => {
  const gateway = new HttpOwnerGateway(async () => Response.json({ owner: { id: 1 } }));
  await expect(gateway.current()).rejects.toThrow(/expected string/);
  const noOwner = new HttpOwnerGateway(async () => Response.json({ owner: null }), {
    create: async () => new Device().create({ challenge: "abc" }),
    login: async () => new Device().login({ challenge: "abc" }),
  });
  await expect(noOwner.create()).rejects.toThrow(/expected object/);
  await expect(noOwner.login()).rejects.toThrow(/expected object/);
});

it("shows the prompts of the browser when it is given no others", async () => {
  // The test process is no browser, so the real prompt fails by itself.
  await expect(new HttpOwnerGateway(request).create()).rejects.toThrow(/WebAuthn/);
  await expect(new HttpOwnerGateway(request).login()).rejects.toThrow(/WebAuthn/);
});

it("asks the browser when it is given no other way to send", async () => {
  const asked = vi.fn<typeof fetch>(async () => Response.json({ owner: null }));
  vi.stubGlobal("fetch", asked);
  try {
    expect(await new HttpOwnerGateway().current()).toBeNull();
    expect(asked).toHaveBeenCalledExactlyOnceWith("/api/session", { method: "GET" });
  } finally {
    vi.unstubAllGlobals();
  }
});
