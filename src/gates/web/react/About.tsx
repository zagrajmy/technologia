import type { ReactNode } from "react";

import { useVersion } from "./services";

const REPOSITORY = "https://github.com/zagrajmy/technologia";
const DOCS = "https://technologia.fancysnake.dev";

/** A link that replaced the page would end a share: the share lasts while the page is open. */
function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="underline" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function About() {
  const version = useVersion();
  return (
    <p className="flex flex-wrap gap-x-2 px-2 text-xs text-muted-foreground">
      <OutsideLink href={`${REPOSITORY}/blob/main/CHANGELOG.md`}>v{version}</OutsideLink>
      <OutsideLink href={DOCS}>Docs</OutsideLink>
      <OutsideLink href={REPOSITORY}>Source</OutsideLink>
      <OutsideLink href={`${REPOSITORY}/blob/main/LICENSE`}>MIT license</OutsideLink>
      <span>
        by <OutsideLink href="https://fancysnake.dev">fancysnake</OutsideLink> from{" "}
        <OutsideLink href="https://zagrajmy.net">Zagrajmy</OutsideLink> team
      </span>
    </p>
  );
}
