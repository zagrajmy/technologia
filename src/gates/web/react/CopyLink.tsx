import { useState, type ReactNode } from "react";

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
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <>
      <p className="link" aria-label={label}>
        {link}
      </p>
      <div className="panel-actions">
        <button
          type="button"
          className="primary"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(link);
          }}
        >
          {copied === link ? "Link copied" : "Copy link"}
        </button>
        {children}
      </div>
    </>
  );
}
