import { useOverlays } from "./overlays";
import { useServices } from "./services";

/** Gives a function that shows a new set of recovery codes. The codes show this one time. */
export function useShowCodes() {
  const { confirm, toast } = useOverlays();
  return async (codes: string[]): Promise<void> => {
    const copy = await confirm({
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
    if (!copy) return;
    await navigator.clipboard.writeText(codes.join("\n"));
    toast("The recovery codes are copied.");
  };
}

/** Gives a function that signs a person up and shows their recovery codes. */
export function useSignUp() {
  const { login } = useServices();
  const showCodes = useShowCodes();
  return async (): Promise<void> => {
    const codes = await login.create();
    if (codes) await showCodes(codes);
  };
}
