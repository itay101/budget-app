import type { TargetStatus } from "@/lib/targets";

/**
 * Each Category Target status's icon and colours (#148): every chip has
 * an icon and a label (budget.target.status in the messages), so colour
 * is never the only signal. Class
 * names are spelled out in full so Tailwind finds them. Credit
 * overspending is amber; cash overspending stays red (ADR 0010).
 */
export const TARGET_STATUS_STYLE: Record<
  TargetStatus,
  { icon: string; chip: string; bar: string; text: string }
> = {
  funded: {
    icon: "check_circle",
    chip: "bg-target-funded-bg text-target-funded-fg",
    bar: "bg-target-funded",
    text: "text-target-funded-fg",
  },
  overfunded: {
    icon: "keyboard_double_arrow_up",
    chip: "bg-target-overfunded-bg text-target-overfunded-fg",
    bar: "bg-target-overfunded",
    text: "text-target-overfunded-fg",
  },
  on_track: {
    icon: "trending_up",
    chip: "bg-target-ontrack-bg text-target-ontrack-fg",
    bar: "bg-target-ontrack",
    text: "text-target-ontrack-fg",
  },
  underfunded: {
    icon: "error",
    chip: "bg-target-underfunded-bg text-target-underfunded-fg",
    bar: "bg-target-underfunded",
    text: "text-target-underfunded-fg",
  },
  overspent: {
    icon: "warning",
    chip: "bg-target-overspent-bg text-target-overspent-fg",
    bar: "bg-target-overspent",
    text: "text-target-overspent-fg",
  },
  credit_overspent: {
    icon: "credit_card",
    chip: "bg-target-credit-bg text-target-credit-fg",
    bar: "bg-target-credit",
    text: "text-target-credit-fg",
  },
  snoozed: {
    icon: "snooze",
    chip: "bg-target-snoozed-bg text-target-snoozed-fg",
    bar: "bg-target-snoozed",
    text: "text-target-snoozed-fg",
  },
  none: {
    icon: "radio_button_unchecked",
    chip: "bg-target-none-bg text-target-none-fg",
    bar: "bg-target-none",
    text: "text-target-none-fg",
  },
};
