import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";

import {
  PasskeyError,
  TooManyOwnersError,
  type LoginDTO,
  type OwnerServiceProtocol,
} from "../../../pacts";
import { clientAddress } from "./address";

export interface SiteOptions {
  /** The address of the app page, such as `https://example.org`. Only that page may change anything. */
  origin: string;
  /** How many proxies stand between the browsers and the service. */
  hops: number;
}

const COOKIE = "login";
const PATH = "/api";
/** A passkey response is a few kilobytes. */
const MAX_BODY_BYTES = 64 * 1024;

/** A body that is not JSON reads as null, which the service refuses as a bad response. */
const address = (context: Context, hops: number): string =>
  clientAddress(
    getConnInfo(context).remote.address ?? "",
    context.req.header("X-Forwarded-For"),
    hops,
  );

const body = (context: Context): Promise<unknown> => context.req.json().catch(() => null);

export function createApi(owners: OwnerServiceProtocol, site: SiteOptions): Hono {
  const api = new Hono().basePath(PATH);

  api.use(bodyLimit({ maxSize: MAX_BODY_BYTES }));
  // Another site could else send its own passkey response from the browser of a
  // person, and log that person in as an owner the other site holds.
  api.use(csrf({ origin: site.origin }));
  api.use(async (context, next) => {
    await next();
    // An answer tells who is logged in, so no proxy may keep it for another browser.
    context.header("Cache-Control", "no-store");
  });

  api.onError((error, context) => {
    if (error instanceof TooManyOwnersError) return context.json({ error: error.message }, 429);
    if (error instanceof PasskeyError) return context.json({ error: error.message }, 401);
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

  return api;
}
