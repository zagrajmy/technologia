import { useCallback, useEffect, useState } from "react";

import { NicknameError, type OwnerAccessDTO } from "../../../pacts/owners";
import { useOverlays } from "./overlays";
import { askUntilTaken, useAskLabel, useAskNickname } from "./questions";
import { useServices } from "./services";
import { useShowCodes } from "./signup";
import { useSaveService, type Act } from "./useSaveService";

/** The nickname, the passkeys and the recovery codes of the logged-in owner, with the actions that change them. */
export function OwnerAccess({ busy, act }: { busy: boolean; act: Act }) {
  const { login } = useServices();
  const { confirm, toast } = useOverlays();
  const run = useSaveService();
  const showCodes = useShowCodes();
  const askLabel = useAskLabel();
  const askNickname = useAskNickname();
  const [access, setAccess] = useState<OwnerAccessDTO | "failed" | null>(null);

  const refresh = useCallback(async () => {
    await run(async () => {
      try {
        setAccess(await login.access());
      } catch (error) {
        setAccess("failed");
        throw error;
      }
    });
  }, [run, login]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const change = (action: () => Promise<unknown>) => act(action, refresh);

  if (!access) return <p>Asking the save service…</p>;
  if (access === "failed") {
    return (
      <button type="button" disabled={busy} onClick={() => act(refresh)}>
        Ask the save service again
      </button>
    );
  }

  const rename = () =>
    change(() =>
      askUntilTaken(
        askNickname,
        (nickname) => login.setNickname(nickname),
        NicknameError,
        access.nickname ?? "",
      ),
    );

  const add = () =>
    change(async () => {
      const label = await askLabel();
      if (label !== null) await login.addPasskey(label);
    });

  const relabel = (id: string, current: string) =>
    change(async () => {
      const label = await askLabel(current);
      if (label !== null) await login.labelPasskey(id, label);
    });

  const remove = (id: string) =>
    change(async () => {
      const agreed = await confirm({
        title: "Remove this passkey?",
        body: "The device that holds it can no longer log you in. Every other login of yours ends.",
        action: "Remove",
        danger: true,
      });
      if (agreed) await login.removePasskey(id);
    });

  const renew = () =>
    change(async () => {
      const agreed = await confirm({
        title: "Make new recovery codes?",
        body: "The codes that you have now stop working. Every other login of yours ends.",
        action: "Make new codes",
      });
      if (agreed) await showCodes(await login.newCodes());
    });

  const endOthers = () =>
    change(async () => {
      await login.endOtherLogins();
      toast("Every other login ended.");
    });

  return (
    <>
      <h3>Nickname</h3>
      <p>
        {access.nickname === null
          ? "You have no nickname, so your view links name no curator."
          : `Your nickname is ${access.nickname}. Everyone who sees one of your view links sees this curator name.`}
      </p>
      {access.namesViewLinks && (
        <p>
          The address of a named view link holds your nickname. When you change the nickname, the
          old address stops working, and another owner can take the old nickname and the address.
          When you remove the nickname, your view links lose their names.
        </p>
      )}
      <button type="button" disabled={busy} onClick={rename}>
        {access.nickname === null ? "Choose a nickname" : "Change the nickname"}
      </button>
      <h3>Passkeys</h3>
      <ul className="saved-list">
        {access.passkeys.map((passkey) => {
          const title = `${passkey.label || "Passkey"}, made on ${passkey.created.toLocaleDateString()}`;
          return (
            <li key={passkey.id}>
              <span>{title}</span>
              <div className="panel-actions">
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Change the label of: ${title}`}
                  onClick={() => relabel(passkey.id, passkey.label)}
                >
                  Label
                </button>
                {/* The last passkey stays, so it has no button to remove it. */}
                {access.passkeys.length > 1 && (
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    aria-label={`Remove: ${title}`}
                    onClick={() => remove(passkey.id)}
                  >
                    Remove
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" disabled={busy} onClick={add}>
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
      <h3>Other logins</h3>
      <p>
        A login lasts 30 days in each browser. If another person can have one of your logins, end
        every login but this one.
      </p>
      <button type="button" disabled={busy} onClick={endOthers}>
        End every other login
      </button>
    </>
  );
}
