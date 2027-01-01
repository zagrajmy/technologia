import { CheckIcon } from "lucide-react";

/** The check mark of a row. The place stays empty when not checked, so the row texts stay aligned. */
export function CheckMark({ checked }: { checked?: boolean }) {
  return <CheckIcon aria-hidden="true" className={checked ? "check" : "check invisible"} />;
}
