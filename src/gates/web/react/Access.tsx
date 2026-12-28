import { useCallback, useEffect, useState } from "react";

import type { OwnerAccessDTO } from "../../../pacts";

import { useOverlays } from "./overlays";
import { useBusy, useSaveService } from "./Saved";
import { useServices } from "./services";
import { useShowCodes } from "./signup";

/** The passkeys and the recovery codes of the logged-in owner, with the actions that change them. */
export function OwnerAccess() {
  const { login } = useServices();
  const { confirm } = useOverlays();
  const run = useSaveService();
  const showCodes = useShowCodes();
  const [access, setAccess] = useState<OwnerAccessDTO | null>(null);

  const refresh = useCallback(async () => {
    await run(async () => setAccess(await login.access()));
  }, [run, login]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { busy, change } = useBusy(refresh);

  if (!access) return <p>Asking the save service…</p>;

  const remove = (id: string) =>
    change(async () => {
      const agreed = await confirm({
        title: "Remove this passkey?",
        body: "The device that holds it can no longer log you in.",
        action: "Remove",
        danger: true,
      });
      if (agreed) await login.removePasskey(id);
    });

  const renew = () =>
    change(async () => {
      const agreed = await confirm({
        title: "Make new recovery codes?",
        body: "The codes that you have now stop working.",
        action: "Make new codes",
      });
      if (agreed) await showCodes(await login.newCodes());
    });

  return (
    <>
      <h3>Passkeys</h3>
      <ul className="saved-list">
        {access.passkeys.map((passkey) => {
          const made = passkey.created.toLocaleDateString();
          return (
            <li key={passkey.id}>
              <span>Passkey made on {made}</span>
              {/* The last passkey stays, so it has no button. */}
              {access.passkeys.length > 1 && (
                <div className="panel-actions">
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    aria-label={`Remove the passkey made on ${made}`}
                    onClick={() => remove(passkey.id)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" disabled={busy} onClick={() => change(() => login.addPasskey())}>
        Add a passkey
      </button>
      <h3>Recovery codes</h3>
      <p>
        {access.codes === 1 ? "1 code still works." : `${access.codes} codes still work.`} A code
        logs you in when you have no passkey.
      </p>
      <button type="button" disabled={busy} onClick={renew}>
        Make new recovery codes
      </button>
    </>
  );
}
