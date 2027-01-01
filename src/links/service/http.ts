import * as z from "zod";

const refusalSchema = z.object({ error: z.string() });

/** The error that stands for each status with which the save service refuses. */
export type Refusals = Record<number, new (message: string) => Error>;

/** Sends one request to the save service. Gives the JSON body of the answer, or null when it has none. */
export type Call = (method: string, path: string, body?: object) => Promise<unknown>;

/** A client of the save service. It throws the error that `refusals` names for the status of a refusal. */
export function saveService(request: typeof fetch, refusals: Refusals): Call {
  return async (method, path, body) => {
    const answer = await request(path, {
      method,
      ...(body && {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
    });
    if (answer.ok) return answer.status === 204 ? null : answer.json();
    const refusal = refusalSchema.safeParse(await answer.json().catch(() => {}));
    const Refusal = refusals[answer.status] ?? Error;
    throw new Refusal(refusal.data?.error ?? `The online service answered ${answer.status}.`);
  };
}
