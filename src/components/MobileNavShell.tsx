"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";

/**
 * Mobile-first app shell: the Sidebar (a server component, passed in as
 * `sidebar`) is rendered off-canvas as a slide-in drawer below the `md`
 * breakpoint, opened via a hamburger button in a small top bar, and shown
 * as the normal persistent start-side column (left, or right in Hebrew) at `md` and up — same as before
 * this component existed.
 *
 * Sidebar/children stay server components; this wrapper only owns the
 * open/closed state and the responsive positioning classes, so none of
 * the data fetching in Sidebar needs to move to the client.
 */
export function MobileNavShell({
  sidebar,
  children,
}: {
  sidebar: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("app");
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Tapping a nav link inside the drawer navigates (changing the
  // pathname) — close the drawer when that happens rather than requiring
  // a separate tap on the backdrop.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Keep the page from scrolling behind an open drawer on mobile.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <header className="sticky top-0 z-20 flex items-center gap-2.5 border-b border-neutral-200 bg-neutral-0 px-200 py-3 md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("openMenu")}
          aria-expanded={open}
          className="-ms-1 grid size-10 place-items-center rounded-lg text-neutral-700 hover:bg-neutral-100"
        >
          <Icon name="menu" label={t("openMenu")} />
        </button>
        <span
          aria-hidden="true"
          className="grid size-7 place-items-center rounded-md bg-brand-700 text-neutral-0"
        >
          <Icon name="savings" filled />
        </span>
        <span className="text-h3 font-bold text-neutral-800">{t("name")}</span>
      </header>

      {open && (
        <div
          onClick={() => setOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-neutral-900/40 md:hidden"
        />
      )}

      <div
        className={
          // h-dvh, not inset-y-0: on an iPhone the drawer stops above
          // Safari's toolbar, so Settings at its foot isn't hidden behind it.
          // From md the column is sticky and one screen tall, so a long page
          // (the budget) can't push Connected apps and Settings below the fold.
          "fixed top-0 start-0 z-40 h-dvh overflow-y-auto bg-neutral-0 shadow-xl transition-transform duration-200 ease-in-out " +
          "md:sticky md:z-auto md:translate-x-0 md:self-start md:shadow-none " +
          // The drawer slides in from the start edge: the right in Hebrew. The RTL
          // offset is mobile-only, so it can't outrank md:translate-x-0 (#199).
          (open ? "translate-x-0" : "-translate-x-full max-md:rtl:translate-x-full")
        }
      >
        {sidebar}
      </div>

      <main className="min-w-0 flex-1 p-200 md:p-400">{children}</main>
    </div>
  );
}
