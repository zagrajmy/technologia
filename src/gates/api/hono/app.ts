import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";

import {
  InvalidFileError,
  NotLoggedInError,
  NotSavedError,
  PasskeyError,
  SaveLimitError,
  StaleCopyError,
  TooManyOwnersError,
  TooManyViewsError,
  type Id,
  type LoginDTO,
  type OwnerServiceProtocol,
  type SavedLibraryServiceProtocol,
} from "../../../pacts";
import { clientAddress } from "./address";

export interface SiteOptions {
  /** The address of the app page, such as `https://example.org`. Only that page may change anything. */
  origin: string;
  /** How many proxies stand between the browsers and the service. */
  hops: number;
  /** The most bytes the export file of one saved library may take. */
  libraryBytes: number;
}

/** What the middleware of the saved libraries tells the handlers. */
type Env = { Variables: { ownerId: Id } };

const COOKIE = "login";
const PATH = "/api";
/** A passkey response is a few kilobytes. */
const MAX_BODY_BYTES = 64 * 1024;

const REFUSALS = [
  [InvalidFileError, 400],
  [NotLoggedInError, 401],
  [PasskeyError, 401],
  [NotSavedError, 404],
  [StaleCopyError, 409],
  [SaveLimitError, 413],
  [TooManyOwnersError, 429],
  [TooManyViewsError, 429],
] as const;

/** The route that saves one library. Only it takes a library in its body. */
const isSave = (context: Context): boolean =>
  context.req.method === "PUT" && /^\/api\/libraries\/[^/]+$/.test(context.req.path);

/** A body that is not JSON reads as null, which the service refuses as a bad response. */
const address = (context: Context, hops: number): string =>
  clientAddress(
    getConnInfo(context).remote.address ?? "",
    context.req.header("X-Forwarded-For"),
    hops,
  );

const body = (context: Context): Promise<unknown> => context.req.json().catch(() => null);

export function createApi(
  owners: OwnerServiceProtocol,
  saved: SavedLibraryServiceProtocol,
  site: SiteOptions,
): Hono<Env> {
  const api = new Hono<Env>().basePath(PATH);

  const smallBody = bodyLimit({ maxSize: MAX_BODY_BYTES });
  const libraryBody = bodyLimit({
    maxSize: site.libraryBytes,
    onError: () => {
      throw new SaveLimitError("This library is too large for the save service.");
    },
  });
  // Every other request keeps the small limit, so a route added later is limited by default.
  api.use((context, next) => (isSave(context) ? libraryBody : smallBody)(context, next));
  // Another site could else send its own passkey response from the browser of a
  // person, and log that person in as an owner the other site holds.
  api.use(csrf({ origin: site.origin }));
  api.use(async (context, next) => {
    await next();
    // An answer tells who is logged in, so no proxy may keep it for another browser.
    context.header("Cache-Control", "no-store");
  });

  api.onError((error, context) => {
    const refusal = REFUSALS.find(([Refusal]) => error instanceof Refusal);
    if (refusal) return context.json({ error: error.message }, refusal[1]);
    // The framework made the answer already, such as the refusal of a large body.
    if (error instanceof HTTPException) return error.getResponse();
    console.error(error);
    return context.json({ error: "The save service failed." }, 500);
  });

  const loggedIn = (context: Context, login: LoginDTO, status: 200 | 201) => {
    setCookie(context, COOKIE, login.token, {
      httpOnly: true,
      // Over HTTPS the cookie travels over HTTPS only.
      secure: site.origin.startsWith("https:"),
      // No other site can send the cookie, so no other site can act as the owner.
      sameSite: "Strict",
      path: PATH,
      expires: login.expires,
    });
    return context.json({ owner: login.owner }, status);
  };

  api.get("/session", async (context) => {
    const token = getCookie(context, COOKIE);
    return context.json({ owner: token ? await owners.owner(token) : null });
  });

  api.post("/owners/options", async (context) =>
    context.json(await owners.beginCreation(address(context, site.hops))),
  );

  api.post("/owners", async (context) =>
    loggedIn(
      context,
      await owners.finishCreation(address(context, site.hops), await body(context)),
      201,
    ),
  );

  api.post("/session/options", async (context) => context.json(await owners.beginLogin()));

  api.post("/session", async (context) =>
    loggedIn(context, await owners.finishLogin(await body(context)), 200),
  );

  api.delete("/session", async (context) => {
    const token = getCookie(context, COOKIE);
    if (token) await owners.logout(token);
    deleteCookie(context, COOKIE, { path: PATH });
    return context.body(null, 204);
  });

  // Every route of the saved libraries is for a logged-in owner.
  api.use("/libraries/*", async (context, next) => {
    const token = getCookie(context, COOKIE);
    const owner = token ? await owners.owner(token) : null;
    if (!owner) throw new NotLoggedInError("Log in to reach your saved libraries.");
    context.set("ownerId", owner.id);
    await next();
  });

  api.get("/libraries", async (context) =>
    context.json({ libraries: await saved.list(context.get("ownerId")) }),
  );

  // A library that the service does not hold reads as null.
  api.get("/libraries/:id", async (context) =>
    context.json(await saved.load(context.get("ownerId"), context.req.param("id"))),
  );

  api.put("/libraries/:id", async (context) => {
    const revision = await saved.save(
      context.get("ownerId"),
      context.req.param("id"),
      context.req.query("name") ?? "",
      context.req.query("seen") ?? null,
      await context.req.text(),
    );
    return context.json({ revision });
  });

  api.delete("/libraries/:id", async (context) => {
    await saved.delete(context.get("ownerId"), context.req.param("id"));
    return context.body(null, 204);
  });

  api.put("/libraries/:id/view", async (context) =>
    context.json({
      view: await saved.setView(context.get("ownerId"), context.req.param("id"), true),
    }),
  );

  api.delete("/libraries/:id/view", async (context) => {
    await saved.setView(context.get("ownerId"), context.req.param("id"), false);
    return context.body(null, 204);
  });

  // A view link needs no login. A token that no link has reads as null.
  api.get("/views/:token", async (context) =>
    context.json(await saved.view(address(context, site.hops), context.req.param("token"))),
  );

  return api;
}
