import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";

import { AddressError, type Id } from "../../../pacts/common";
import { InvalidFileError } from "../../../pacts/library";
import {
  LastPasskeyError,
  NicknameError,
  NotLoggedInError,
  PasskeyError,
  RecoveryCodeError,
  StaleLoginError,
  TooManyOwnersError,
  type LoginDTO,
  type OwnerServiceProtocol,
} from "../../../pacts/owners";
import {
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  TooManyViewLinkRequestsError,
  type SavedLibraryServiceProtocol,
} from "../../../pacts/saved";
import { clientAddress } from "./address";

export interface SiteOptions {
  /** The address of the app page, such as `https://example.org`. Only that page may change anything. */
  origin: string;
  /** How many proxies stand between the browsers and the service. */
  hops: number;
  /** The most bytes the export file of one saved library may take. */
  libraryBytes: number;
}

/** What the middleware of a logged-in owner tells the handlers. */
type Env = { Variables: { ownerId: Id; token: string; fresh: boolean } };

const COOKIE = "login";
const PATH = "/api";
/** A passkey response is a few kilobytes. */
const MAX_BODY_BYTES = 64 * 1024;

const REFUSALS = [
  [AddressError, 400],
  [InvalidFileError, 400],
  [NotLoggedInError, 401],
  [PasskeyError, 401],
  [RecoveryCodeError, 401],
  [StaleLoginError, 403],
  [NotSavedError, 404],
  [LastPasskeyError, 409],
  [StaleCopyError, 409],
  [SaveLimitError, 413],
  [NicknameError, 422],
  [TooManyOwnersError, 429],
  [TooManyViewLinkRequestsError, 429],
] as const;

/** The route that saves one library. Only it takes a library in its body. */
const isSave = (context: Context): boolean =>
  context.req.method === "PUT" && /^\/api\/libraries\/[^/]+$/.test(context.req.path);

/** The network address of the browser, behind the proxies of the site. */
const address = (context: Context, hops: number): string =>
  clientAddress(
    getConnInfo(context).remote.address ?? "",
    context.req.header("X-Forwarded-For"),
    hops,
  );

/** A body that is not JSON reads as null, which the service refuses as a bad response. */
const body = (context: Context): Promise<unknown> => context.req.json().catch(() => null);

/** The label for a passkey, in the address. A request with none gives the empty label. */
const sentLabel = (context: Context): string => context.req.query("label") ?? "";

/** The recovery code in a body. A body with none reads as the empty code, which no owner has. */
const sentCode = (sent: unknown): string =>
  typeof sent === "object" && sent !== null && "code" in sent && typeof sent.code === "string"
    ? sent.code
    : "";

/**
 * A value of the address that the store looks up or keeps as sent. PostgreSQL fails on a NUL
 * character. A label needs no check, as the service takes its control characters out.
 */
function withoutNul<Sent extends string | null>(sent: Sent): Sent {
  if (sent?.includes("\0")) throw new AddressError("The address holds a NUL character.");
  return sent;
}

// A person who holds only a copy of the cookie must not take the account from its owner.
const requireFresh: MiddlewareHandler<Env> = async (context, next) => {
  if (!context.get("fresh")) {
    throw new StaleLoginError(
      "Log in again to change your passkeys or your recovery codes. If you have no passkey, log out, then log in with a recovery code.",
    );
  }
  await next();
};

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

  /** Ends the login that the browser held, so a person who logs in again leaves no second login behind. */
  const setLoginCookie = async (context: Context, login: LoginDTO) => {
    const held = getCookie(context, COOKIE);
    if (held) await owners.logout(held);
    setCookie(context, COOKIE, login.token, {
      httpOnly: true,
      // Over HTTPS the cookie travels over HTTPS only.
      secure: site.origin.startsWith("https:"),
      // No other site can send the cookie, so no other site can act as the owner.
      sameSite: "Strict",
      path: PATH,
      expires: login.expires,
    });
  };

  api.get("/session", async (context) => {
    const token = getCookie(context, COOKIE);
    const login = token ? await owners.login(token) : null;
    return context.json({ owner: login?.owner ?? null });
  });

  api.post("/owners/options", async (context) =>
    context.json(await owners.beginCreation(address(context, site.hops))),
  );

  api.post("/owners", async (context) => {
    const created = await owners.finishCreation(
      address(context, site.hops),
      await body(context),
      sentLabel(context),
    );
    await setLoginCookie(context, created);
    return context.json({ owner: created.owner, codes: created.codes }, 201);
  });

  api.post("/session/options", async (context) => context.json(await owners.beginLogin()));

  api.post("/session", async (context) => {
    const login = await owners.finishLogin(await body(context));
    await setLoginCookie(context, login);
    return context.json({ owner: login.owner }, 200);
  });

  api.post("/session/code", async (context) => {
    const login = await owners.loginWithCode(sentCode(await body(context)));
    await setLoginCookie(context, login);
    return context.json({ owner: login.owner }, 200);
  });

  api.delete("/session", async (context) => {
    const token = getCookie(context, COOKIE);
    if (token) await owners.logout(token);
    deleteCookie(context, COOKIE, { path: PATH });
    return context.body(null, 204);
  });

  // Every route of the saved libraries, and of the access of an owner, is for a logged-in owner.
  const requireOwner: MiddlewareHandler<Env> = async (context, next) => {
    const token = getCookie(context, COOKIE);
    const login = token ? await owners.login(token) : null;
    if (!token || !login) throw new NotLoggedInError("Log in to continue.");
    context.set("ownerId", login.owner.id);
    context.set("token", token);
    context.set("fresh", login.fresh);
    await next();
  };
  api.use("/libraries/*", requireOwner);
  api.use("/owner/*", requireOwner);

  api.get("/owner", async (context) => context.json(await owners.access(context.get("ownerId"))));

  api.post("/owner/passkeys/options", requireFresh, async (context) =>
    context.json(await owners.beginPasskey(context.get("ownerId"))),
  );

  // Only a fresh login gets the challenge that this request answers, so it needs no second check.
  api.post("/owner/passkeys", async (context) => {
    await owners.finishPasskey(context.get("ownerId"), await body(context), sentLabel(context));
    return context.body(null, 204);
  });

  api.put("/owner/passkeys/:id", async (context) => {
    const id = withoutNul(context.req.param("id"));
    await owners.labelPasskey(context.get("ownerId"), id, sentLabel(context));
    return context.body(null, 204);
  });

  api.delete("/owner/passkeys/:id", requireFresh, async (context) => {
    await owners.removePasskey(
      context.get("ownerId"),
      withoutNul(context.req.param("id")),
      context.get("token"),
    );
    return context.body(null, 204);
  });

  api.post("/owner/codes", requireFresh, async (context) =>
    context.json({
      codes: await owners.newCodes(context.get("ownerId"), context.get("token")),
    }),
  );

  api.delete("/owner/logins", async (context) => {
    await owners.endOtherLogins(context.get("ownerId"), context.get("token"));
    return context.body(null, 204);
  });

  // A request with no nickname takes the nickname away.
  api.put("/owner/nickname", async (context) => {
    await owners.setNickname(context.get("ownerId"), context.req.query("nickname") ?? "");
    return context.body(null, 204);
  });

  api.get("/libraries", async (context) =>
    context.json({ libraries: await saved.list(context.get("ownerId")) }),
  );

  // A library that the service does not hold reads as null.
  api.get("/libraries/:id", async (context) =>
    context.json(await saved.load(context.get("ownerId"), withoutNul(context.req.param("id")))),
  );

  api.put("/libraries/:id", async (context) => {
    const revision = await saved.save(
      context.get("ownerId"),
      withoutNul(context.req.param("id")),
      withoutNul(context.req.query("name") ?? ""),
      withoutNul(context.req.query("seen") ?? null),
      await context.req.text(),
    );
    return context.json({ revision });
  });

  api.delete("/libraries/:id", async (context) => {
    await saved.delete(context.get("ownerId"), withoutNul(context.req.param("id")));
    return context.body(null, 204);
  });

  api.put("/libraries/:id/view", async (context) =>
    context.json({
      viewToken: await saved.openViewLink(
        context.get("ownerId"),
        withoutNul(context.req.param("id")),
      ),
    }),
  );

  api.delete("/libraries/:id/view", async (context) => {
    await saved.closeViewLink(context.get("ownerId"), withoutNul(context.req.param("id")));
    return context.body(null, 204);
  });

  // A view link needs no login. A token that no link has reads as null.
  api.get("/views/:token", async (context) =>
    context.json(await saved.loadViewed(address(context, site.hops), context.req.param("token"))),
  );

  return api;
}
