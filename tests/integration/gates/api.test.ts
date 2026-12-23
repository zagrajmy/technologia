import { beforeEach, expect, it } from "vitest";

import { HttpOwnerGateway } from "../../../src/links/login/http";
import { Device } from "../passkeys";
import { startService } from "../service";

let service: Awaited<ReturnType<typeof startService>>;

beforeEach(async () => {
  service = await startService();
});

/** The cookie that the service sets when it creates an owner. */
async function loginCookie({ request }: typeof service, device = new Device()): Promise<string> {
  const options = await request("/api/owners/options", { method: "POST" });
  const answer = await request("/api/owners", {
    method: "POST",
    body: JSON.stringify(device.create(await options.json())),
  });
  expect(answer.status).toBe(201);
  return answer.headers.get("Set-Cookie") ?? "";
}

it("sets a login cookie that scripts and other sites cannot use", async () => {
  const cookie = await loginCookie(service);
  expect(cookie).toMatch(/^login=[\da-f-]{72}; /);
  expect(cookie).toContain("; HttpOnly");
  expect(cookie).toContain("; Secure");
  expect(cookie).toContain("; SameSite=Strict");
  expect(cookie).toContain("; Path=/api");
  expect(cookie).toMatch(/; Expires=\w{3}, \d{2} \w{3} \d{4}/);
});

it("lets the cookie travel over plain HTTP on a developer's machine", async () => {
  const device = new Device();
  device.origin = "http://localhost:5173";
  device.host = "localhost";
  const cookie = await loginCookie(await startService(device.origin), device);
  expect(cookie).not.toContain("Secure");
});

it("removes the cookie on logout", async () => {
  const answer = await service.request("/api/session", { method: "DELETE" });
  expect(answer.status).toBe(204);
  expect(answer.headers.get("Set-Cookie")).toMatch(/^login=; Max-Age=0; Path=\/api/);
});

it("tells proxies to keep no answer", async () => {
  const answer = await service.api.request("/api/session");
  expect(await answer.json()).toEqual({ owner: null });
  expect(answer.headers.get("Cache-Control")).toBe("no-store");
});

it.each(["/api/owners", "/api/session"])("refuses a body that is not JSON at %s", async (path) => {
  const answer = await service.request(path, { method: "POST", body: "not json" });
  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "The passkey response is not valid." });
});

it("refuses a body larger than a passkey response", async () => {
  const answer = await service.request("/api/session", {
    method: "POST",
    body: "x".repeat(64 * 1024 + 1),
  });
  expect(answer.status).toBe(413);
});

it("answers 429 to an address that created too many owners", async () => {
  const gateway = () => {
    const device = new Device();
    return new HttpOwnerGateway(service.request, {
      create: async ({ optionsJSON }) => device.create(optionsJSON),
      login: async ({ optionsJSON }) => device.login(optionsJSON),
    });
  };
  await Promise.all(Array.from({ length: 5 }, () => gateway().create()));
  const answer = await service.request("/api/owners/options", { method: "POST" });
  expect(answer.status).toBe(429);
});

it.each([
  ["another site", { Origin: "https://evil.example" }],
  ["a sender that names no site", undefined],
])("lets %s log nobody in with a passkey response of its own", async (_, headers) => {
  const device = new Device();
  await loginCookie(service, device);
  const options = await service.request("/api/session/options", { method: "POST" });
  const response = JSON.stringify(device.login(await options.json()));

  // A form on another site can send any text, and the browser names that site.
  const forged = await service.api.request("/api/session", {
    method: "POST",
    body: response,
    headers,
  });
  expect(forged.status).toBe(403);
  expect(forged.headers.get("Set-Cookie")).toBeNull();

  const own = await service.request("/api/session", { method: "POST", body: response });
  expect(own.status).toBe(200);
});

it.each([
  ["POST", "/api/owners/options"],
  ["POST", "/api/owners"],
  ["POST", "/api/session/options"],
  ["DELETE", "/api/session"],
])("refuses %s %s from another site", async (method, path) => {
  const answer = await service.api.request(path, {
    method,
    headers: { Origin: "https://evil.example" },
  });
  expect(answer.status).toBe(403);
});
