import { useOverlays } from "./overlays";
import { useServices } from "./services";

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

/** Gives a function that asks for the label of a passkey. Null when the person cancels. */
export function useAskLabel() {
  const { confirm } = useOverlays();
  return async (current = ""): Promise<string | null> => {
    const typed = { label: current };
    const agreed = await confirm({
      title: "Label the passkey",
      body: "A label tells this passkey from your other ones. You can leave it empty, and you can change it later.",
      details: (
        <div className="panel-form">
          <input
            aria-label="Passkey label"
            defaultValue={current}
            onChange={(event) => {
              typed.label = event.target.value;
            }}
          />
        </div>
      ),
      action: "Continue",
    });
    return agreed ? typed.label : null;
  };
}

/** Gives a function that asks for a label, signs a person up and shows their recovery codes. */
export function useSignUp() {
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
