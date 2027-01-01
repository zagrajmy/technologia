import { useCallback, useEffect, useState, type ReactNode } from "react";

import { NicknameError, type OwnerAccessDTO } from "../../../pacts/owners";
import { useOverlays } from "./overlays";
import { askUntilTaken, useAskLabel, useAskNickname } from "./questions";
import { useServices } from "./services";
import { useShowCodes } from "./signup";
import { Button } from "./ui/button";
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

  if (!access) return <p>Loading…</p>;
  if (access === "failed") {
    return (
      <Button variant="outline" disabled={busy} onClick={() => act(refresh)}>
        Try again
      </Button>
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
        body: "The device that holds it can no longer log you in. You are logged out in every other browser.",
        action: "Remove",
        danger: true,
      });
      if (agreed) await login.removePasskey(id);
    });

  const renew = () =>
    change(async () => {
      const agreed = await confirm({
        title: "Make new recovery codes?",
        body: "The codes that you have now stop working. You are logged out in every other browser.",
        action: "Make new codes",
      });
      if (agreed) await showCodes(await login.newCodes());
    });

  const endOthers = () =>
    change(async () => {
      await login.endOtherLogins();
      toast("You are logged out in every other browser.");
    });

  return (
    <>
      <div className="setting">
        <SettingRow
          title={<h3>Nickname</h3>}
          state={access.nickname ?? "None. Your view links show no name."}
        >
          <Button
            variant="outline"
            disabled={busy}
            aria-label={`${access.nickname === null ? "Choose" : "Change"}: nickname`}
            onClick={rename}
          >
            {access.nickname === null ? "Choose" : "Change"}
          </Button>
        </SettingRow>
        {access.namesViewLinks && (
          <p>
            The address of a named view link holds your nickname. When you change the nickname, the
            old address stops working, and another person can take the old nickname and the address.
            When you remove the nickname, your view links lose their names.
          </p>
        )}
      </div>
      <div className="setting">
        <h3>Passkeys</h3>
        <ul className="passkeys">
          {access.passkeys.map((passkey) => {
            const name = passkey.label || "Passkey";
            const made = passkey.created.toLocaleDateString();
            return (
              <li key={passkey.id}>
                <SettingRow
                  title={<div className="saved-name">{name}</div>}
                  state={`Made on ${made}`}
                >
                  <div className="panel-actions">
                    <Button
                      variant="outline"
                      disabled={busy}
                      aria-label={`Rename: ${name}, made on ${made}`}
                      onClick={() => relabel(passkey.id, passkey.label)}
                    >
                      Rename
                    </Button>
                    {/* The last passkey stays, so it has no button to remove it. */}
                    {access.passkeys.length > 1 && (
                      <Button
                        variant="destructive"
                        disabled={busy}
                        aria-label={`Remove: ${name}, made on ${made}`}
                        onClick={() => remove(passkey.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </SettingRow>
              </li>
            );
          })}
        </ul>
        <Button variant="outline" disabled={busy} onClick={add}>
          Add a passkey
        </Button>
      </div>
      <div className="setting">
        <SettingRow
          title={<h3>Recovery codes</h3>}
          state={access.codes === 1 ? "1 code still works." : `${access.codes} codes still work.`}
        >
          <Button variant="outline" disabled={busy} onClick={renew}>
            Make new codes
          </Button>
        </SettingRow>
      </div>
      <div className="setting">
        <SettingRow title={<h3>Other browsers</h3>} state="A login lasts 30 days in each browser.">
          <Button
            variant="outline"
            disabled={busy}
            aria-label="Log them out: other browsers"
            onClick={endOthers}
          >
            Log them out
          </Button>
        </SettingRow>
      </div>
    </>
  );
}

/** What a setting is and its state, then its buttons. */
function SettingRow({
  title,
  state,
  children,
}: {
  title: ReactNode;
  state: string;
  children: ReactNode;
}) {
  return (
    <div className="row">
      <div>
        {title}
        <p>{state}</p>
      </div>
      {children}
    </div>
  );
}
