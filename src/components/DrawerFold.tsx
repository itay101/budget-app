"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";

/**
 * One folding section of the Ready to Assign drawer (Mint redesign, #292):
 * a `<details>` named by its title, whose summary row shows the title, an
 * optional aside while folded (the Breakdown's total) and a chevron.
 */
export function DrawerFold({
  title,
  startsOpen,
  aside,
  className = "",
  children,
}: {
  title: string;
  startsOpen: boolean;
  /** Shown beside the chevron only while folded. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startsOpen);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} aria-label={title} className={className}>
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-sm text-small font-medium uppercase tracking-wide text-neutral-600 [&::-webkit-details-marker]:hidden">
        {title}
        <span className="flex items-center gap-1 normal-case tracking-normal">
          {!open && aside}
          <Icon name={open ? "expand_less" : "expand_more"} />
        </span>
      </summary>
      {children}
    </details>
  );
}
