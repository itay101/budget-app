import { Icon } from "@/components/Icon";

/** The chevron that folds a group away and opens it again (#409, #410). */
export function CollapseToggle({
  collapsed,
  onToggle,
  label,
  className = "",
}: {
  collapsed: boolean;
  onToggle: () => void;
  /** What the button does, e.g. "Collapse Bills". */
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={label}
      title={label}
      className={"grid size-6 shrink-0 place-items-center rounded-sm text-neutral-500 hover:bg-neutral-200 hover:text-neutral-800 " + className}
    >
      <Icon name={collapsed ? "chevron_right" : "expand_more"} />
    </button>
  );
}
