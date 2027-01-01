import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpOwnerGateway } from "../../../src/links/login/http";
import { Device, ORIGIN } from "../passkeys";
import { startService } from "../service";

let service: Awaited<ReturnType<typeof startService>>;

beforeEach(async () => {
  service = await startService();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The answer of the service when it creates an owner. */
async function created({ request }: typeof service, device = new Device()): Promise<Response> {
  const options = await request("/api/owners/options", { method: "POST" });
  const answer = await request("/api/owners", {
    method: "POST",
    body: JSON.stringify(device.create(await options.json())),
  });
  expect(answer.status).toBe(201);
  return answer;
}

/** The cookie that the service sets when it creates an owner. */
const loginCookie = async (site: typeof service, device = new Device()): Promise<string> =>
  (await created(site, device)).headers.get("Set-Cookie") ?? "";

it("gives a new owner their id and eight recovery codes", async () => {
  const answer = await created(service);
  expect(await answer.json()).toEqual({
    owner: { id: expect.stringMatching(/^[\da-f-]{36}$/) },
    codes: expect.any(Array),
  });
});

it("sets the login cookie for a recovery code, and answers 401 to a code that no owner has", async () => {
  const { codes } = await (await created(service)).json();
  await service.request("/api/session", { method: "DELETE" });
  const answer = await service.request("/api/session/code", {
    method: "POST",
    body: JSON.stringify({ code: codes[0] }),
  });
  expect(answer.status).toBe(200);
  expect(answer.headers.get("Set-Cookie")).toMatch(/^login=[\da-f-]{72}; /);
  expect(await answer.json()).toEqual({ owner: { id: expect.any(String) } });

  const bodies = [
    JSON.stringify({ code: codes[0] }),
    JSON.stringify({ code: 7 }),
    JSON.stringify({ other: codes[1] }),
    JSON.stringify(codes[1]),
    "null",
    "not json",
  ];
  await Promise.all(
    bodies.map(async (body) => {
      const refused = await service.request("/api/session/code", { method: "POST", body });
      expect(refused.status).toBe(401);
      expect(refused.headers.get("Set-Cookie")).toBeNull();
      expect(await refused.json()).toEqual({
        error: "No recovery code that still works matches this text.",
      });
    }),
  );
});

it("lets a logged-in owner see, add and remove passkeys and make new recovery codes", async () => {
  const first = new Device();
  const second = new Device();
  await created(service, first);

  const options = await service.request("/api/owner/passkeys/options", { method: "POST" });
  expect(options.status).toBe(200);
  const added = await service.request("/api/owner/passkeys", {
    method: "POST",
    body: JSON.stringify(second.create(await options.json())),
  });
  expect(added.status).toBe(204);

  const access = await service.request("/api/owner");
  expect(await access.json()).toEqual({
    passkeys: [
      { id: first.credentialId, created: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), label: "" },
      {
        id: second.credentialId,
        created: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        label: "",
      },
    ],
    codes: 8,
    nickname: null,
    namesViewLinks: false,
  });

  const removed = await service.request(`/api/owner/passkeys/${first.credentialId}`, {
    method: "DELETE",
  });
  expect(removed.status).toBe(204);
  const last = await service.request(`/api/owner/passkeys/${second.credentialId}`, {
    method: "DELETE",
  });
  expect(last.status).toBe(409);
  expect(await last.json()).toEqual({
    error: "This is your only passkey. Add another one, then remove this one.",
  });

  const renewed = await service.request("/api/owner/codes", { method: "POST" });
  expect(renewed.status).toBe(200);
  expect((await renewed.json()).codes).toHaveLength(8);
});

it("keeps the label in the address of a new passkey, and changes it later", async () => {
  const first = new Device();
  const second = new Device();
  const options = await service.request("/api/owners/options", { method: "POST" });
  await service.request("/api/owners?label=My%20phone", {
    method: "POST",
    body: JSON.stringify(first.create(await options.json())),
  });
  const more = await service.request("/api/owner/passkeys/options", { method: "POST" });
  await service.request("/api/owner/passkeys?label=Laptop", {
    method: "POST",
    body: JSON.stringify(second.create(await more.json())),
  });
  const labels = async () => {
    const access = await (await service.request("/api/owner")).json();
    return access.passkeys.map((passkey: { label: string }) => passkey.label);
  };
  expect(await labels()).toEqual(["My phone", "Laptop"]);

  const changed = await service.request(`/api/owner/passkeys/${second.credentialId}?label=Key`, {
    method: "PUT",
  });
  expect(changed.status).toBe(204);
  expect(await labels()).toEqual(["My phone", "Key"]);
  const emptied = await service.request(`/api/owner/passkeys/${first.credentialId}`, {
    method: "PUT",
  });
  expect(emptied.status).toBe(204);
  expect(await labels()).toEqual(["", "Key"]);
});

it("answers 401 to a new passkey that is not valid", async () => {
  await created(service);
  const answer = await service.request("/api/owner/passkeys", { method: "POST", body: "not json" });
  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "The passkey response is not valid." });
});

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
  await Promise.all(Array.from({ length: 5 }, () => gateway().create("")));
  const answer = await service.request("/api/owners/options", { method: "POST" });
  expect(answer.status).toBe(429);
});

it("creates no owner past the limit when one address finishes six sign-ups at the same moment", async () => {
  const bodies = await Promise.all(
    Array.from({ length: 6 }, async () => {
      const options = await service.request("/api/owners/options", { method: "POST" });
      return JSON.stringify(new Device().create(await options.json()));
    }),
  );
  const answers = await Promise.all(
    bodies.map((body) => service.request("/api/owners", { method: "POST", body })),
  );
  expect(answers.map((answer) => answer.status).toSorted()).toEqual([201, 201, 201, 201, 201, 429]);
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

it.each(
  [
    { method: "GET", path: "/api/libraries" },
    { method: "GET", path: "/api/libraries/lib" },
    { method: "PUT", path: "/api/libraries/lib" },
    { method: "DELETE", path: "/api/libraries/lib" },
    { method: "PUT", path: "/api/libraries/lib/view" },
    { method: "DELETE", path: "/api/libraries/lib/view" },
    { method: "GET", path: "/api/owner" },
    { method: "POST", path: "/api/owner/passkeys/options" },
    { method: "POST", path: "/api/owner/passkeys" },
    { method: "DELETE", path: "/api/owner/passkeys/passkey" },
    { method: "POST", path: "/api/owner/codes" },
  ].flatMap((route) => [
    { ...route, login: "no login", cookie: "" },
    { ...route, login: "a login that is unknown", cookie: "login=unknown" },
  ]),
)("answers 401 to $method $path with $login", async ({ method, path, cookie }) => {
  const headers = { Origin: ORIGIN, Cookie: cookie };
  const answer = await service.api.request(path, { method, headers });
  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "Log in to continue." });
});

const FILE = JSON.stringify({ version: 1, categories: {}, labels: {} });
/** An export file of exactly that many bytes. */
const padded = (bytes: number) => FILE + " ".repeat(bytes - FILE.length);

it("saves a library with no name and nothing seen, and answers null for one it does not hold", async () => {
  await loginCookie(service);
  const saved = await service.request("/api/libraries/lib", { method: "PUT", body: FILE });
  expect(saved.status).toBe(200);
  const { revision } = await saved.json();

  const listed = await service.request("/api/libraries");
  expect(await listed.json()).toEqual({
    libraries: [{ id: "lib", name: "", revision, viewToken: null, viewName: null }],
  });
  const missing = await service.request("/api/libraries/other");
  expect(missing.status).toBe(200);
  expect(await missing.json()).toBeNull();

  const again = await service.request("/api/libraries/lib", { method: "PUT", body: FILE });
  expect(again.status).toBe(409);
  const deleted = await service.request("/api/libraries/lib", { method: "DELETE" });
  expect(deleted.status).toBe(204);
});

it("shows a library through its view link with no login, and null once the link is off", async () => {
  await loginCookie(service);
  await service.request("/api/libraries/lib?name=Mine", { method: "PUT", body: FILE });
  const turnedOn = await service.request("/api/libraries/lib/view", { method: "PUT" });
  expect(turnedOn.status).toBe(200);
  const { viewToken } = await turnedOn.json();
  expect(viewToken).toMatch(/^[\da-f-]{36}$/);

  // A request with no cookie, from another network address.
  const visit = () =>
    service.api.request(
      `/api/views/${viewToken}`,
      {},
      { incoming: { socket: { remoteAddress: "203.0.113.9" } } },
    );
  const shown = await visit();
  expect(shown.status).toBe(200);
  expect(shown.headers.get("Cache-Control")).toBe("no-store");
  expect(await shown.json()).toEqual({ name: "Mine", file: JSON.parse(FILE), curator: null });

  const turnedOff = await service.request("/api/libraries/lib/view", { method: "DELETE" });
  expect(turnedOff.status).toBe(204);
  const gone = await visit();
  expect(gone.status).toBe(200);
  expect(await gone.json()).toBeNull();
});

it("keeps the nickname of an owner, shows it as the curator of a view link, and answers 422 to a bad one", async () => {
  await loginCookie(service);
  await service.request("/api/libraries/lib?name=Mine", { method: "PUT", body: FILE });
  const { viewToken } = await (
    await service.request("/api/libraries/lib/view", { method: "PUT" })
  ).json();
  const curator = async () =>
    (
      await (
        await service.api.request(
          `/api/views/${viewToken}`,
          {},
          { incoming: { socket: { remoteAddress: "203.0.113.9" } } },
        )
      ).json()
    ).curator;
  const nickname = async () => (await (await service.request("/api/owner")).json()).nickname;

  const set = await service.request("/api/owner/nickname?nickname=Calm-Otter-7", { method: "PUT" });
  expect(set.status).toBe(204);
  expect(await nickname()).toBe("calm-otter-7");
  expect(await curator()).toBe("calm-otter-7");

  const refused = await service.request("/api/owner/nickname?nickname=admin", { method: "PUT" });
  expect(refused.status).toBe(422);
  expect(await refused.json()).toEqual({ error: "This nickname is reserved. Choose another one." });
  expect(await nickname()).toBe("calm-otter-7");

  const cleared = await service.request("/api/owner/nickname", { method: "PUT" });
  expect(cleared.status).toBe(204);
  expect(await nickname()).toBeNull();
  expect(await curator()).toBeNull();
});

it("names a view link for an owner with the right, shows it with no login, and answers 403 to an owner with no right and 422 to a bad name", async () => {
  const name = (value: string) =>
    service.request(`/api/libraries/lib/view/name?name=${value}`, { method: "PUT" });
  // A request with no cookie, from another network address.
  const visit = async (path: string) =>
    (
      await service.api.request(
        path,
        {},
        { incoming: { socket: { remoteAddress: "203.0.113.9" } } },
      )
    ).json();

  await loginCookie(service);
  await service.request("/api/libraries/lib?name=Mine", { method: "PUT", body: FILE });
  await service.request("/api/libraries/lib/view", { method: "PUT" });
  await service.request("/api/owner/nickname?nickname=calm-otter-7", { method: "PUT" });

  const noRight = await name("magic");
  expect(noRight.status).toBe(403);
  expect(await noRight.json()).toEqual({
    error:
      "This view link cannot take a name. A name needs a view link that is on, a nickname, and the right to name view links.",
  });

  await service.letName("calm-otter-7");
  expect((await (await service.request("/api/owner")).json()).namesViewLinks).toBe(true);
  expect((await name("Magic")).status).toBe(204);
  const { libraries } = await (await service.request("/api/libraries")).json();
  expect(libraries).toEqual([expect.objectContaining({ viewName: "magic" })]);
  const shown = { name: "Mine", file: JSON.parse(FILE), curator: "calm-otter-7" };
  expect(await visit("/api/views/calm-otter-7/magic")).toEqual(shown);
  expect(await visit(`/api/views/${libraries[0].viewToken}`)).toEqual(shown);
  expect(await visit("/api/views/calm-otter-7/other")).toBeNull();

  const reserved = await name("admin");
  expect(reserved.status).toBe(422);
  expect(await reserved.json()).toEqual({ error: "This name is reserved. Choose another one." });

  // A second owner, with no right, asks for the same name.
  await service.request("/api/session", { method: "DELETE" });
  await loginCookie(service);
  await service.request("/api/libraries/lib?name=Theirs", { method: "PUT", body: FILE });
  await service.request("/api/libraries/lib/view", { method: "PUT" });
  await service.request("/api/owner/nickname?nickname=bold-heron-12", { method: "PUT" });
  expect((await name("magic")).status).toBe(403);
  expect(await visit("/api/views/bold-heron-12/magic")).toBeNull();
  expect(await visit("/api/views/calm-otter-7/magic")).toEqual(shown);

  const cleared = await service.request("/api/libraries/lib/view/name", { method: "PUT" });
  expect(cleared.status).toBe(204);
});

it("takes the name away from a view link, so the named address shows nothing", async () => {
  const visit = async () => (await service.request("/api/views/calm-otter-7/magic")).json();
  await loginCookie(service);
  await service.request("/api/libraries/lib?name=Mine", { method: "PUT", body: FILE });
  await service.request("/api/libraries/lib/view", { method: "PUT" });
  await service.request("/api/owner/nickname?nickname=calm-otter-7", { method: "PUT" });
  await service.letName("calm-otter-7");
  await service.request("/api/libraries/lib/view/name?name=magic", { method: "PUT" });
  expect(await visit()).not.toBeNull();

  const cleared = await service.request("/api/libraries/lib/view/name", { method: "PUT" });
  expect(cleared.status).toBe(204);
  expect(await visit()).toBeNull();
});

it("answers 401 to the name of a view link from nobody", async () => {
  const answer = await service.request("/api/libraries/lib/view/name?name=magic", {
    method: "PUT",
  });
  expect(answer.status).toBe(401);
});

it("counts a view by name against the views of one address", async () => {
  await Promise.all(
    Array.from({ length: 60 }, () => service.request("/api/views/calm-otter-7/magic")),
  );
  expect((await service.request("/api/views/calm-otter-7/magic")).status).toBe(429);
});

it("answers 401 to a nickname from nobody", async () => {
  const answer = await service.request("/api/owner/nickname?nickname=calm-otter-7", {
    method: "PUT",
  });
  expect(answer.status).toBe(401);
});

it("answers 404 to a view link for a library that is not saved", async () => {
  await loginCookie(service);
  const answers = await Promise.all(
    ["PUT", "DELETE"].map((method) => service.request("/api/libraries/gone/view", { method })),
  );
  expect(answers.map((answer) => answer.status)).toEqual([404, 404]);
  expect(await answers[0]?.json()).toEqual({ error: "This library is no longer saved online." });
});

it("answers 429 to an address that started too many passkey prompts", async () => {
  const start = (path: string) => service.request(path, { method: "POST" });
  const answers = await Promise.all(
    Array.from({ length: 30 }, () => start("/api/session/options")),
  );
  expect(answers.every((answer) => answer.status === 200)).toBe(true);
  const refused = await start("/api/session/options");
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({
    error: "Too many passkey prompts from your network. Try again in a minute.",
  });
  expect((await start("/api/owners/options")).status).toBe(429);
  service.visitor.address = "203.0.113.2";
  expect((await start("/api/session/options")).status).toBe(200);
});

it("counts the IPv6 addresses of one network as one address", async () => {
  const start = () => service.request("/api/session/options", { method: "POST" });
  service.visitor.address = "2001:db8:1:2::1";
  await Promise.all(Array.from({ length: 30 }, start));
  service.visitor.address = "2001:db8:1:2:9:9:9:9";
  expect((await start()).status).toBe(429);
  service.visitor.address = "2001:db8:1:3::1";
  expect((await start()).status).toBe(200);
});

it("answers 429 to an address that asked for too many views", async () => {
  const answers = await Promise.all(
    Array.from({ length: 60 }, () => service.request("/api/views/token")),
  );
  expect(answers.every((answer) => answer.status === 200)).toBe(true);
  const refused = await service.request("/api/views/token");
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({
    error: "Too many requests from your network. Try again in a minute.",
  });
  service.visitor.address = "203.0.113.2";
  expect((await service.request("/api/views/token")).status).toBe(200);
});

it("answers 400 to a library that is not an export file", async () => {
  await loginCookie(service);
  const answer = await service.request("/api/libraries/lib", { method: "PUT", body: "{}" });
  expect(answer.status).toBe(400);
  expect(await answer.json()).toEqual({ error: "The file is not a Technologia export." });
});

it("takes a library of one megabyte and answers 413 to one byte more", async () => {
  await loginCookie(service);
  const fits = await service.request("/api/libraries/lib", {
    method: "PUT",
    body: padded(1024 * 1024),
  });
  expect(fits.status).toBe(200);
  const large = await service.request("/api/libraries/other", {
    method: "PUT",
    body: padded(1024 * 1024 + 1),
  });
  expect(large.status).toBe(413);
  expect(await large.json()).toEqual({ error: "This library is too large for the save service." });
});

it("keeps the small limit for a body that is not a save", async () => {
  const answer = await service.request("/api/libraries/lib", {
    method: "DELETE",
    body: "x".repeat(64 * 1024 + 1),
  });
  expect(answer.status).toBe(413);
});

it("keeps the small limit for a PUT that is not a save", async () => {
  const answer = await service.request("/api/session", {
    method: "PUT",
    body: "x".repeat(64 * 1024 + 1),
  });
  expect(answer.status).toBe(413);
});

it.each([
  ["PUT", "/api/libraries/lib"],
  ["DELETE", "/api/libraries/lib"],
  ["POST", "/api/owners/options"],
  ["POST", "/api/owners"],
  ["POST", "/api/session/options"],
  ["POST", "/api/session/code"],
  ["DELETE", "/api/session"],
  ["POST", "/api/owner/passkeys/options"],
  ["POST", "/api/owner/passkeys"],
  ["DELETE", "/api/owner/passkeys/passkey"],
  ["POST", "/api/owner/codes"],
])("refuses %s %s from another site", async (method, path) => {
  const answer = await service.api.request(path, {
    method,
    headers: { Origin: "https://evil.example" },
  });
  expect(answer.status).toBe(403);
});

function expectNoErrorLog() {
  expect(console.error).not.toHaveBeenCalled();
}

// The answers to bad input are refusals, so the service writes no error for them.
describe("bad input", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(expectNoErrorLog);

  it.each([
    { method: "GET", path: "/api/libraries/a%00b" },
    { method: "PUT", path: "/api/libraries/a%00b" },
    { method: "DELETE", path: "/api/libraries/a%00b" },
    { method: "PUT", path: "/api/libraries/a%00b/view" },
    { method: "DELETE", path: "/api/libraries/a%00b/view" },
    { method: "PUT", path: "/api/libraries/lib?name=a%00b" },
    { method: "PUT", path: "/api/libraries/lib?seen=a%00b" },
    { method: "PUT", path: "/api/owner/passkeys/a%00b" },
    { method: "DELETE", path: "/api/owner/passkeys/a%00b" },
  ])("answers 400 to a NUL character in $method $path", async ({ method, path }) => {
    await loginCookie(service);
    const answer = await service.request(path, { method, body: method === "PUT" ? FILE : null });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "The address holds a NUL character." });
  });

  it("answers 401, not 400, to a NUL character from nobody", async () => {
    const answer = await service.request("/api/libraries/a%00b");
    expect(answer.status).toBe(401);
  });

  it("shows nothing for a view token with a NUL character, and counts the request", async () => {
    const answer = await service.request("/api/views/a%00b");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toBeNull();
    await Promise.all(Array.from({ length: 59 }, () => service.request("/api/views/a%00b")));
    expect((await service.request("/api/views/a%00b")).status).toBe(429);
  });

  it("answers 413 to a library id that is too long", async () => {
    await loginCookie(service);
    const save = (id: string) =>
      service.request(`/api/libraries/${id}`, { method: "PUT", body: FILE });
    expect((await save("x".repeat(200))).status).toBe(200);
    const answer = await save("x".repeat(201));
    expect(answer.status).toBe(413);
    expect(await answer.json()).toEqual({
      error: "The id of this library is too long for the save service.",
    });
  });

  it.each(["/api/owners", "/api/session"])(
    "answers 401 to a passkey response with a NUL character at %s",
    async (path) => {
      const device = new Device();
      const options = await (await service.request(`${path}/options`, { method: "POST" })).json();
      const refused = async (response: object) => {
        const answer = await service.request(path, {
          method: "POST",
          body: JSON.stringify(response),
        });
        expect(answer.status).toBe(401);
        expect(await answer.json()).toEqual({ error: "The passkey response is not valid." });
      };
      await refused(device.login({ challenge: "a\0b" }));
      await refused({ ...device.login(options), id: "a\0b" });
    },
  );

  it("keeps a label without its control characters, at sign-up, for a new passkey and at a rename", async () => {
    const added = new Device();
    const labels = async () => {
      const { passkeys } = await (await service.request("/api/owner")).json();
      return passkeys.map(({ label }: { label: string }) => label).toSorted();
    };
    const options = await service.request("/api/owners/options", { method: "POST" });
    const signUp = await service.request("/api/owners?label=My%00%20phone%0A", {
      method: "POST",
      body: JSON.stringify(new Device().create(await options.json())),
    });
    expect(signUp.status).toBe(201);
    const more = await service.request("/api/owner/passkeys/options", { method: "POST" });
    const addition = await service.request("/api/owner/passkeys?label=Lap%00top", {
      method: "POST",
      body: JSON.stringify(added.create(await more.json())),
    });
    expect(addition.status).toBe(204);
    expect(await labels()).toEqual(["Laptop", "My phone"]);

    const rename = await service.request(
      `/api/owner/passkeys/${added.credentialId}?label=Old%00%20laptop`,
      { method: "PUT" },
    );
    expect(rename.status).toBe(204);
    expect(await labels()).toEqual(["My phone", "Old laptop"]);
  });

  it("answers 401 to a new passkey whose id is longer than 1023 bytes", async () => {
    const options = await service.request("/api/owners/options", { method: "POST" });
    const answer = await service.request("/api/owners", {
      method: "POST",
      body: JSON.stringify(new Device(1024).create(await options.json())),
    });
    expect(answer.status).toBe(401);
    expect(await answer.json()).toEqual({ error: "The passkey response is not valid." });
  });

  it("answers 401 to a new owner and to a new passkey whose passkey has an owner already", async () => {
    const taken = new Device();
    await created(service, taken);
    const refusal = { error: "This passkey is in use already. Make a new one." };

    const options = await service.request("/api/owners/options", { method: "POST" });
    const signUp = await service.request("/api/owners", {
      method: "POST",
      body: JSON.stringify(taken.create(await options.json())),
    });
    expect(signUp.status).toBe(401);
    expect(await signUp.json()).toEqual(refusal);

    await created(service);
    const more = await service.request("/api/owner/passkeys/options", { method: "POST" });
    const added = await service.request("/api/owner/passkeys", {
      method: "POST",
      body: JSON.stringify(taken.create(await more.json())),
    });
    expect(added.status).toBe(401);
    expect(await added.json()).toEqual(refusal);
  });
});

const MINUTE = 60_000;
const STALE = {
  error:
    "Log in again to change your passkeys or your recovery codes. If you have no passkey, log out, then log in with a recovery code.",
};

it("answers 403 to a change of the passkeys or the recovery codes from a login older than ten minutes", async () => {
  const device = new Device();
  await created(service, device);
  service.passTime(10 * MINUTE + 1);
  const changes = [
    ["POST", "/api/owner/passkeys/options"],
    ["DELETE", `/api/owner/passkeys/${device.credentialId}`],
    ["POST", "/api/owner/codes"],
  ] as const;
  await Promise.all(
    changes.map(async ([method, path]) => {
      const refused = await service.request(path, { method });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual(STALE);
    }),
  );
  const access = await (await service.request("/api/owner")).json();
  expect(access).toMatchObject({ passkeys: [{ id: device.credentialId }], codes: 8 });

  const options = await service.request("/api/session/options", { method: "POST" });
  await service.request("/api/session", {
    method: "POST",
    body: JSON.stringify(device.login(await options.json())),
  });
  expect((await service.request("/api/owner/codes", { method: "POST" })).status).toBe(200);
});

it("takes the passkey of a prompt that a fresh login started, after the login stopped being fresh", async () => {
  await created(service);
  service.passTime(8 * MINUTE);
  const options = await service.request("/api/owner/passkeys/options", { method: "POST" });
  service.passTime(3 * MINUTE);
  const added = await service.request("/api/owner/passkeys", {
    method: "POST",
    body: JSON.stringify(new Device().create(await options.json())),
  });
  expect(added.status).toBe(204);
});

it("refuses the cookie of every other login after the owner ends the other logins", async () => {
  const { codes } = await (await created(service)).json();
  const other = await startService(ORIGIN, true);
  const recovered = await other.request("/api/session/code", {
    method: "POST",
    body: JSON.stringify({ code: codes[0] }),
  });
  expect(recovered.status).toBe(200);
  expect((await other.request("/api/owner")).status).toBe(200);

  const ended = await service.request("/api/owner/logins", { method: "DELETE" });
  expect(ended.status).toBe(204);
  expect((await other.request("/api/owner")).status).toBe(401);
  expect((await service.request("/api/owner")).status).toBe(200);
});

it("answers 401 to a request from nobody that ends the other logins", async () => {
  expect((await service.request("/api/owner/logins", { method: "DELETE" })).status).toBe(401);
});

it.each([
  ["new recovery codes", "POST", "/api/owner/codes"],
  ["a removed passkey", "DELETE", "/api/owner/passkeys/"],
] as const)("ends every other login with %s", async (_change, method, path) => {
  const first = new Device();
  const { codes } = await (await created(service, first)).json();
  const options = await service.request("/api/owner/passkeys/options", { method: "POST" });
  await service.request("/api/owner/passkeys", {
    method: "POST",
    body: JSON.stringify(new Device().create(await options.json())),
  });
  const other = await startService(ORIGIN, true);
  await other.request("/api/session/code", {
    method: "POST",
    body: JSON.stringify({ code: codes[0] }),
  });

  const target = path.endsWith("/") ? path + first.credentialId : path;
  expect((await service.request(target, { method })).ok).toBe(true);
  expect((await other.request("/api/owner")).status).toBe(401);
  expect((await service.request("/api/owner")).status).toBe(200);
});

it("ends the login that a browser held when the browser logs in again", async () => {
  const device = new Device();
  const held = await loginCookie(service, device);
  const options = await service.request("/api/session/options", { method: "POST" });
  await service.request("/api/session", {
    method: "POST",
    body: JSON.stringify(device.login(await options.json())),
  });
  const old = await service.api.request("/api/owner", {
    headers: { Cookie: held.slice(0, held.indexOf(";")), Origin: ORIGIN },
  });
  expect(old.status).toBe(401);
  expect((await service.request("/api/owner")).status).toBe(200);
});
