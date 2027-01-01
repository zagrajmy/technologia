import { CheckIcon } from "lucide-react";

/** The check mark of a row. The place stays empty when not checked, so the row texts stay aligned. */
export function CheckMark({ checked }: { checked?: boolean }) {
  return (
    <span className="check" aria-hidden="true">
      {checked && <CheckIcon className="size-4" />}
    </span>
  );
}
