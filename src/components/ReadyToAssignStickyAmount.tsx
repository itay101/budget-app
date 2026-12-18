"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { READY_TO_ASSIGN_CARD_ID, READY_TO_ASSIGN_STYLE } from "@/components/ReadyToAssignPill";
import { formatMilliunits } from "@/lib/money";
import type { ReadyToAssignState } from "@/lib/readyToAssign";

/**
 * A small copy of the Ready to Assign figure for the sticky month toolbar
 * (#292). The figure itself lives in the card at the top of the budget
 * page; once that card scrolls under the toolbar, this copy fades in so
 * the number stays in sight while assigning further down the list.
 *
 * It is a plain label, not a button: the card is the one control that
 * opens the drawer, so screen readers and tests find a single trigger.
 */
export function ReadyToAssignStickyAmount({
  state,
  total,
  currency,
}: {
  state: ReadyToAssignState;
  total: number;
  currency: string;
}) {
  const t = useTranslations("budget.readyToAssign");
  const [cardHidden, setCardHidden] = useState(false);
  const style = READY_TO_ASSIGN_STYLE[state];

  useEffect(() => {
    const card = document.getElementById(READY_TO_ASSIGN_CARD_ID);
    if (!card || typeof IntersectionObserver === "undefined") return;
    // The toolbar covers roughly the top 130px, so the card counts as
    // hidden once it is behind it.
    const observer = new IntersectionObserver(
      ([entry]) => setCardHidden(!entry.isIntersecting),
      { rootMargin: "-130px 0px 0px 0px" },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, []);

  return (
    <span
      aria-hidden={!cardHidden}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-small font-medium transition-opacity ${style.fill} ${cardHidden ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <Icon name={style.icon} className="text-[18px]" />
      <span className="hidden md:inline">{t(`states.${state}.label`)}</span>
      <span className="font-semibold tabular-nums" dir="ltr">
        {formatMilliunits(total, currency)}
      </span>
    </span>
  );
}
