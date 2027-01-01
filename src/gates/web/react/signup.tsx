import { useId, useState, type InputHTMLAttributes } from "react";

import { suggestNickname } from "./nickname";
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

interface TextQuestion {
  title: string;
  body: string;
  action: string;
  /** What the field holds when the question opens. */
  current: string;
  field: InputHTMLAttributes<HTMLInputElement>;
  /** Gives a text for the field. With it, the question has a button that uses it. */
  suggest?: () => string;
  /** Why the last answer was turned down. */
  refusal?: string;
}

/** The field of a text question. A question keeps its details as first drawn, so the field holds its own text. */
function TextAnswer({
  current,
  field,
  suggest,
  refusal,
  onChange,
}: Pick<TextQuestion, "current" | "field" | "suggest" | "refusal"> & {
  onChange: (text: string) => void;
}) {
  const [text, setText] = useState(current);
  const refusalId = useId();
  const change = (next: string) => {
    setText(next);
    onChange(next);
  };
  return (
    <>
      {refusal && (
        <p id={refusalId} className="refusal">
          {refusal}
        </p>
      )}
      <div className="panel-form">
        <input
          {...field}
          value={text}
          aria-invalid={refusal ? true : undefined}
          aria-describedby={refusal ? refusalId : undefined}
          onChange={(event) => change(event.target.value)}
        />
        {suggest && (
          <button type="button" onClick={() => change(suggest())}>
            Suggest
          </button>
        )}
      </div>
    </>
  );
}

/** Gives a function that asks for one text. Null when the person cancels. */
function useAskText() {
  const { confirm } = useOverlays();
  return async ({ title, body, action, ...answer }: TextQuestion): Promise<string | null> => {
    let typed = answer.current;
    const agreed = await confirm({
      title,
      body,
      action,
      details: (
        <TextAnswer
          {...answer}
          onChange={(text) => {
            typed = text;
          }}
        />
      ),
    });
    return agreed ? typed : null;
  };
}

/** Gives a function that asks for the label of a passkey. Null when the person cancels. */
export function useAskLabel() {
  const askText = useAskText();
  return (current = "") =>
    askText({
      title: "Label the passkey",
      body: "A label tells this passkey from your other ones. You can leave it empty, and you can change it later.",
      action: "Continue",
      current,
      field: { "aria-label": "Passkey label" },
    });
}

/** Gives a function that asks for the nickname of the owner. Null when the person cancels. */
export function useAskNickname() {
  const askText = useAskText();
  return (current: string, refusal?: string) =>
    askText({
      title: "Choose a nickname",
      body: "Everyone who sees one of your view links sees this curator name. Use a nickname, not your real name. Leave it empty to have none.",
      action: "Save",
      current,
      field: {
        "aria-label": "Nickname",
        autoCapitalize: "none",
        autoComplete: "off",
        spellCheck: false,
      },
      suggest: suggestNickname,
      refusal,
    });
}

/** Gives a function that asks for the name of a view link. Null when the person cancels. */
export function useAskViewLinkName() {
  const askText = useAskText();
  return (current: string, refusal?: string) =>
    askText({
      title: "Name the view link",
      body: "The name goes into the address of the link, after your nickname. Anyone can guess a name, so a named link makes the library public. Leave it empty to have no name.",
      action: "Save",
      current,
      field: {
        "aria-label": "Name of the view link",
        autoCapitalize: "none",
        autoComplete: "off",
        spellCheck: false,
      },
      refusal,
    });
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
