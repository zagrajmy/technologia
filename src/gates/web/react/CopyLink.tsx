import { useState, type ReactNode } from "react";

import { useOverlays } from "./overlays";
import { Button } from "./ui/button";

/**
 * The address of a link, and a button that copies it. The button says the link
 * is copied only while it shows the address that it copied, so a new link
 * never reads as copied. `children` are more actions beside the button.
 */
export function CopyLink({
  link,
  label,
  children,
}: {
  link: string;
  label: string;
  children?: ReactNode;
}) {
  const { toast } = useOverlays();
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <>
      <p className="link" aria-label={label}>
        {link}
      </p>
      <div className="panel-actions">
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(link);
            } catch {
              toast("The browser did not copy the link. Select the address and copy it.");
            }
          }}
        >
          {copied === link ? "Link copied" : "Copy link"}
        </Button>
        {children}
      </div>
    </>
  );
}
