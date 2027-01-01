import type { Act } from "./useSaveService";

import { useOverlays } from "./overlays";
import { useAskLabel } from "./questions";
import { useServices } from "./services";
import { Button } from "./ui/button";

/** Gives a function that shows a new set of recovery codes. The codes show this one time. */
export function useShowCodes() {
  const { confirm, toast } = useOverlays();
  const show = (codes: string[]): Promise<boolean> =>
    confirm({
      title: "Keep your recovery codes",
      body: "A code logs you in when you have no passkey. Each code works once. The codes do not show again, so keep them in a safe place.",
      details: (
        <ul className="codes" aria-label="Recovery codes">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      ),
      action: "Copy the codes",
      cancel: "Close",
    });
  // The codes show only once, so the dialog comes back until the copy works or the person closes it.
  const keep = async (codes: string[]): Promise<void> => {
    if (!(await show(codes))) return;
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      toast("The recovery codes are copied.");
    } catch {
      toast("The browser did not copy the codes. Copy them from the list.");
      await keep(codes);
    }
  };
  return keep;
}

/** Gives a function that asks for a label, signs a person up and shows their recovery codes. */
function useSignUp() {
  const { login } = useServices();
  const showCodes = useShowCodes();
  const askLabel = useAskLabel();
  return async (): Promise<void> => {
    const label = await askLabel();
    if (label === null) return;
    const codes = await login.create(label);
    if (codes) await showCodes(codes);
  };
}

/** The two ways in for a person who is not logged in. */
export function LoginActions({ busy, act }: { busy: boolean; act: Act }) {
  const { login } = useServices();
  const signUp = useSignUp();
  return (
    <div className="panel-actions">
      <Button disabled={busy} onClick={() => act(() => login.login())}>
        Log in
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => act(signUp)}>
        Sign up
      </Button>
    </div>
  );
}
