import { PUBLIC_NAME_MAX_LETTERS, PUBLIC_NAME_MIN_LETTERS, RESERVED_PUBLIC_NAMES } from "../specs";

export type PublicNameProblem = "shape" | "reserved";

const SHAPE = /^[\da-z][\da-z-]*[\da-z]$/;

/**
 * Why nobody may take `name` as a name that the public sees. Null when the
 * name is good: small letters a to z, digits and hyphens, within the length
 * limits, with no hyphen at either end, and not reserved.
 */
export function publicNameProblem(name: string): PublicNameProblem | null {
  if (
    name.length < PUBLIC_NAME_MIN_LETTERS ||
    name.length > PUBLIC_NAME_MAX_LETTERS ||
    !SHAPE.test(name)
  ) {
    return "shape";
  }
  return RESERVED_PUBLIC_NAMES.includes(name) ? "reserved" : null;
}
