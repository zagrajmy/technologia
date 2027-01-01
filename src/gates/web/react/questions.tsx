import { useId, useState, type InputHTMLAttributes } from "react";

import { type RefusalError } from "../../../pacts/common";
import { suggestNickname } from "./nickname";
import { useOverlays } from "./overlays";
import { Button } from "./ui/button";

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
          <Button variant="outline" onClick={() => change(suggest())}>
            Suggest
          </Button>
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

/**
 * Asks for a name and writes it. After a refusal of the kind `Refusal`, the
 * question comes back with the reason and the typed name. Any other error
 * rejects.
 */
export async function askUntilTaken(
  ask: (current: string, refusal?: string) => Promise<string | null>,
  write: (name: string) => Promise<void>,
  Refusal: new (message: string) => RefusalError,
  current: string,
  refusal?: string,
): Promise<void> {
  const name = await ask(current, refusal);
  if (name === null) return;
  try {
    await write(name);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    await askUntilTaken(ask, write, Refusal, name, error.message);
  }
}

/** The field of a name that the public sees. */
const NAME_FIELD = { autoCapitalize: "none", autoComplete: "off", spellCheck: false } as const;

/** Gives a function that asks for the label of a passkey. Null when the person cancels. */
export function useAskLabel() {
  const askText = useAskText();
  return (current = "") =>
    askText({
      title: "Name the passkey",
      body: "A name tells this passkey from your other ones. You can leave it empty, and you can change it later.",
      action: "Continue",
      current,
      field: { "aria-label": "Passkey name" },
    });
}

/** Gives a function that asks for the nickname of the owner. Null when the person cancels. */
export function useAskNickname() {
  const askText = useAskText();
  return (current: string, refusal?: string) =>
    askText({
      title: "Choose a nickname",
      body: "Everyone who sees one of your view links sees this nickname. Do not use your real name. Leave it empty to have none.",
      action: "Save",
      current,
      field: { "aria-label": "Nickname", ...NAME_FIELD },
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
      field: { "aria-label": "Name of the view link", ...NAME_FIELD },
      refusal,
    });
}
