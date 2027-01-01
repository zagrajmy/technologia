import { beforeEach, expect, it, vi } from "vitest";

import { HttpOwnerGateway, type PasskeyPromptsProtocol } from "../../../src/links/login/http";
import { TooManyRequestsError } from "../../../src/pacts/common";
import {
  LastPasskeyError,
  NicknameError,
  PasskeyError,
  RecoveryCodeError,
  StaleLoginError,
} from "../../../src/pacts/owners";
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

/** A browser that holds no cookie, at the same service with the same owners. */
const freshBrowser = async () => {
  request = vi.fn<typeof fetch>((await startService(undefined, true)).request);
};

/** What the browser throws when the person closes a prompt. */
const closed = () => Object.assign(new Error("closed"), { name: "NotAllowedError" });

it("knows nobody in a browser that never logged in", async () => {
  expect(await browser().gateway.current()).toBeNull();
});

it("creates an owner with a new passkey and stays logged in", async () => {
  const { gateway, prompts } = browser();
  const created = await gateway.create("");
  expect(created).toEqual({
    owner: { id: expect.stringMatching(/^[\da-f-]{36}$/) },
    codes: expect.any(Array),
  });
  expect(created?.codes).toHaveLength(8);
  expect(await gateway.current()).toEqual(created?.owner);
  expect(prompts.create).toHaveBeenCalledExactlyOnceWith({
    optionsJSON: expect.objectContaining({ rp: { name: "Technologia", id: "tech.example" } }),
  });
});

it("logs the owner in again with the same passkey", async () => {
  const { gateway } = browser();
  const owner = (await gateway.create(""))?.owner;
  await gateway.logout();
  expect(await gateway.current()).toBeNull();

  expect(await gateway.login()).toEqual(owner);
  expect(await gateway.current()).toEqual(owner);
});

it("logs the owner in with a recovery code in a browser with no passkey, one time", async () => {
  const created = await browser().gateway.create("");
  const code = created?.codes[0] ?? "";
  await freshBrowser();
  const { gateway } = browser();
  expect(await gateway.current()).toBeNull();

  expect(await gateway.recover(code)).toEqual(created?.owner);
  expect(request).toHaveBeenLastCalledWith("/api/session/code", {
    method: "POST",
    body: JSON.stringify({ code }),
    headers: { "Content-Type": "application/json" },
  });
  expect(await gateway.current()).toEqual(created?.owner);

  await gateway.logout();
  const refusal = gateway.recover(code);
  await expect(refusal).rejects.toThrow(
    new RecoveryCodeError("No recovery code that still works matches this text."),
  );
  await expect(refusal).rejects.toBeInstanceOf(RecoveryCodeError);
  expect(await gateway.current()).toBeNull();
});

it("attaches a passkey after a login with a recovery code, and logs in with it", async () => {
  const created = await browser().gateway.create("");
  await freshBrowser();
  const { gateway, device, prompts } = browser();
  await gateway.recover(created?.codes[0] ?? "");
  request.mockClear();

  expect(await gateway.addPasskey("")).toBe(true);
  expect(request).toHaveBeenNthCalledWith(1, "/api/owner/passkeys/options", { method: "POST" });
  expect(request).toHaveBeenNthCalledWith(2, "/api/owner/passkeys?label=", {
    method: "POST",
    body: expect.stringContaining(`"id":"${device.credentialId}"`),
    headers: { "Content-Type": "application/json" },
  });
  expect(prompts.create).toHaveBeenCalledExactlyOnceWith({
    optionsJSON: expect.objectContaining({
      excludeCredentials: [expect.objectContaining({ type: "public-key" })],
    }),
  });
  await gateway.logout();
  expect(await gateway.login()).toEqual(created?.owner);
});

it("shows the passkeys and the count of recovery codes of the owner", async () => {
  const { gateway, device } = browser();
  const before = Date.now();
  await gateway.create("");
  const access = await gateway.access();
  expect(request).toHaveBeenLastCalledWith("/api/owner", { method: "GET" });
  expect(access).toEqual({
    passkeys: [{ id: device.credentialId, created: expect.any(Date), label: "" }],
    codes: 8,
    nickname: null,
    namesViewLinks: false,
  });
  expect(access.passkeys[0]?.created.getTime()).toBeGreaterThanOrEqual(before);
  expect(access.passkeys[0]?.created.getTime()).toBeLessThanOrEqual(Date.now());
});

it("attaches no passkey when the person closes the prompt", async () => {
  const { gateway, prompts } = browser();
  await gateway.create("");
  request.mockClear();
  prompts.create.mockRejectedValueOnce(closed());
  expect(await gateway.addPasskey("")).toBe(false);
  expect(request).toHaveBeenCalledOnce();
  expect((await gateway.access()).passkeys).toHaveLength(1);
});

it("removes a passkey, but not the last one", async () => {
  const first = browser();
  await first.gateway.create("");
  const second = browser();
  await second.gateway.addPasskey("");
  await first.gateway.removePasskey(first.device.credentialId);
  expect(request).toHaveBeenLastCalledWith(
    `/api/owner/passkeys/${encodeURIComponent(first.device.credentialId)}`,
    { method: "DELETE" },
  );
  expect((await first.gateway.access()).passkeys).toEqual([
    { id: second.device.credentialId, created: expect.any(Date), label: "" },
  ]);

  const refusal = first.gateway.removePasskey(second.device.credentialId);
  await expect(refusal).rejects.toThrow(
    new LastPasskeyError("This is your only passkey. Add another one, then remove this one."),
  );
  await expect(refusal).rejects.toBeInstanceOf(LastPasskeyError);
});

it("gives a new passkey its label, and changes the label later", async () => {
  const first = browser();
  await first.gateway.create("My phone & more");
  expect(request).toHaveBeenLastCalledWith(
    "/api/owners?label=My+phone+%26+more",
    expect.objectContaining({ method: "POST" }),
  );
  const second = browser();
  await second.gateway.addPasskey("Laptop");
  const labels = async () => (await first.gateway.access()).passkeys.map(({ label }) => label);
  expect(await labels()).toEqual(["My phone & more", "Laptop"]);

  await first.gateway.labelPasskey(second.device.credentialId, "Key?");
  expect(request).toHaveBeenLastCalledWith(
    `/api/owner/passkeys/${encodeURIComponent(second.device.credentialId)}?label=Key%3F`,
    { method: "PUT" },
  );
  await first.gateway.labelPasskey(first.device.credentialId, "");
  expect(await labels()).toEqual(["", "Key?"]);
});

it("names a passkey in the address so that no letter of it reads as a part of the path", async () => {
  const asked = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  await new HttpOwnerGateway(asked).removePasskey("a/b?c");
  expect(asked).toHaveBeenCalledExactlyOnceWith("/api/owner/passkeys/a%2Fb%3Fc", {
    method: "DELETE",
  });
  await new HttpOwnerGateway(asked).labelPasskey("a/b?c", "");
  expect(asked).toHaveBeenLastCalledWith("/api/owner/passkeys/a%2Fb%3Fc?label=", {
    method: "PUT",
  });
});

it("ends the login of every other browser of the owner", async () => {
  const first = browser();
  const created = await first.gateway.create("");
  await freshBrowser();
  const second = browser();
  await second.gateway.recover(created?.codes[0] ?? "");
  await second.gateway.endOtherLogins();
  expect(request).toHaveBeenLastCalledWith("/api/owner/logins", { method: "DELETE" });
  expect(await second.gateway.current()).toEqual(created?.owner);
  await expect(first.gateway.access()).rejects.toThrow("Log in to continue.");
});

it("tells when the service refuses a stale login", async () => {
  const { gateway } = browser();
  await gateway.create("");
  service.passTime(11 * 60_000);
  await expect(gateway.newCodes()).rejects.toBeInstanceOf(StaleLoginError);
  await expect(gateway.addPasskey("")).rejects.toBeInstanceOf(StaleLoginError);
});

it("makes a new set of recovery codes that cancels the old set", async () => {
  const { gateway } = browser();
  const created = await gateway.create("");
  const renewed = await gateway.newCodes();
  expect(request).toHaveBeenLastCalledWith("/api/owner/codes", { method: "POST" });
  expect(renewed).toHaveLength(8);
  expect(renewed).not.toEqual(created?.codes);
  await gateway.logout();
  await expect(gateway.recover(created?.codes[0] ?? "")).rejects.toThrow(RecoveryCodeError);
  expect(await gateway.recover(renewed[0] ?? "")).toEqual(created?.owner);
});

it("sends a passkey response as JSON", async () => {
  const { gateway, device } = browser();
  await gateway.create("");
  expect(request).toHaveBeenNthCalledWith(1, "/api/owners/options", { method: "POST" });
  expect(request).toHaveBeenNthCalledWith(2, "/api/owners?label=", {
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
  expect(await gateway.create("")).toBeNull();
  expect(request).toHaveBeenCalledOnce();
  expect(await gateway.current()).toBeNull();
});

it("logs nobody in when the person closes the prompt", async () => {
  const { gateway, prompts } = browser();
  await gateway.create("");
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
  await expect(gateway.create("")).rejects.toThrow(new TypeError("broken"));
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
  await Promise.all(Array.from({ length: 5 }, () => browser().gateway.create("")));
  const refusal = browser().gateway.create("");
  await expect(refusal).rejects.toThrow(
    new TooManyRequestsError("Too many people signed up from this network. Try again in an hour."),
  );
  await expect(refusal).rejects.toBeInstanceOf(TooManyRequestsError);

  service.visitor.address = "203.0.113.2";
  expect(await browser().gateway.create("")).not.toBeNull();
});

/** A static host answers an unknown path with a page. */
const missingPage = async () => new Response("<!doctype html>", { status: 404 });

it("fails when no save service answers", async () => {
  const gateway = new HttpOwnerGateway(missingPage);
  const failure = gateway.current();
  await expect(failure).rejects.toThrow(new Error("The online service answered 404."));
  await expect(failure).rejects.not.toBeInstanceOf(PasskeyError);
  await expect(
    new HttpOwnerGateway(async () => new Response("<!doctype html>")).current(),
  ).rejects.toThrow(SyntaxError);
});

it("sets the nickname of the owner, takes it away, and tells why the service refuses one", async () => {
  const { gateway } = browser();
  await gateway.create("");
  await gateway.setNickname("Calm-Otter-7");
  expect(request).toHaveBeenLastCalledWith("/api/owner/nickname?nickname=Calm-Otter-7", {
    method: "PUT",
  });
  expect((await gateway.access()).nickname).toBe("calm-otter-7");

  const refusal = gateway.setNickname("a & b");
  await expect(refusal).rejects.toThrow(/^A nickname has 3 to 40 characters/);
  await expect(refusal).rejects.toBeInstanceOf(NicknameError);
  expect(request).toHaveBeenLastCalledWith("/api/owner/nickname?nickname=a+%26+b", {
    method: "PUT",
  });

  await gateway.setNickname("");
  expect((await gateway.access()).nickname).toBeNull();
});

it("fails on an answer that is not the one it asked for", async () => {
  const gateway = new HttpOwnerGateway(async () => Response.json({ owner: { id: 1 } }));
  await expect(gateway.current()).rejects.toThrow(/expected string/);
  const noOwner = new HttpOwnerGateway(async () => Response.json({ owner: null }), {
    create: async () => new Device().create({ challenge: "abc" }),
    login: async () => new Device().login({ challenge: "abc" }),
  });
  await expect(noOwner.create("")).rejects.toThrow(/expected object/);
  await expect(noOwner.login()).rejects.toThrow(/expected object/);
  await expect(noOwner.recover("code")).rejects.toThrow(/expected object/);
  await expect(noOwner.access()).rejects.toThrow(/expected array/);
  await expect(noOwner.newCodes()).rejects.toThrow(/expected array/);
  const noCodes = new HttpOwnerGateway(async () => Response.json({ owner: { id: "owner" } }), {
    create: async () => new Device().create({ challenge: "abc" }),
    login: async () => new Device().login({ challenge: "abc" }),
  });
  await expect(noCodes.create("")).rejects.toThrow(/expected array/);
});

it("shows the prompts of the browser when it is given no others", async () => {
  // The test process is no browser, so the real prompt fails by itself.
  await expect(new HttpOwnerGateway(request).create("")).rejects.toThrow(/WebAuthn/);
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
