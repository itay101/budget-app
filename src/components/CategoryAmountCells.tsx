import { useTranslations } from "next-intl";
import { milliunitsToNumber } from "@/lib/money";
import { MoneyInput } from "@/components/MoneyInput";
import { MoveMoneyPopover } from "@/components/MoveMoneyPopover";
import { Icon } from "@/components/Icon";
import { ActivityLink } from "@/components/ActivityLink";

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/**
 * Budgeted reads as plain text until the row is hovered or the field is
 * focused (Mint redesign, #292): from `sm` up the border and the Save
 * check only show then, so a page of categories isn't a page of empty
 * boxes. On phones the field keeps its border, since there's no hover.
 * The check is faded, not removed, so it stays in the tab order and
 * clickable, and Enter still saves.
 */
const QUIET_INPUT =
  "w-full rounded-md border border-neutral-200 bg-neutral-0 px-2 py-1 text-end text-body tabular-nums sm:w-28 sm:border-transparent sm:bg-transparent sm:hover:border-neutral-300 sm:hover:bg-neutral-0 focus:border-brand-700 focus:bg-neutral-0 focus:outline-hidden focus:ring-1 focus:ring-brand-700";
const QUIET_SAVE =
  "rounded-md px-1.5 py-1 text-small text-brand-700 transition-opacity hover:bg-brand-50 focus:opacity-100 sm:opacity-0 sm:group-hover/budgeted:opacity-100 sm:group-focus-within/budgeted:opacity-100";

/**
 * A budget-page category row's three money cells (Budgeted, Activity,
 * Available), shared by CategoryGroupSection and HiddenCategoriesSection so
 * both rows stay identical. Renders as siblings to drop into the row's
 * grid; on mobile each cell gets its own small label.
 */
export function CategoryAmountCells({
  category,
  month,
  currency,
  setBudgeted,
  transferAvailable,
  categoryOptions,
}: {
  category: {
    id: string;
    name: string;
    budgeted: number;
    activity: number;
    available: number;
    overspending?: number;
    creditOverspending?: number;
  };
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  currency: string;
  setBudgeted: (formData: FormData) => Promise<void>;
  transferAvailable: (formData: FormData) => Promise<void>;
  categoryOptions: GroupOption[];
}) {
  const t = useTranslations("budget.table");
  const tCommon = useTranslations("common");
  return (
    <>
      <form
        action={setBudgeted}
        className="group/budgeted order-4 sm:order-none sm:col-span-1 sm:flex sm:items-center sm:justify-end sm:gap-1"
      >
        <input type="hidden" name="categoryId" value={category.id} />
        <input type="hidden" name="month" value={month} />
        <label className="mb-1 block text-small text-neutral-600 sm:hidden">
          {t("budgeted")}
        </label>
        <div className="flex items-center gap-1">
          <MoneyInput
            name="amount"
            aria-label={t("budgetedFor", { category: category.name })}
            currency={currency}
            defaultValue={milliunitsToNumber(category.budgeted)}
            className={QUIET_INPUT}
          />
          <button
            type="submit"
            className={QUIET_SAVE}
            title={tCommon("save")}
          >
            <Icon name="check" label={tCommon("save")} />
          </button>
        </div>
      </form>
      <div className="order-5 self-end text-end text-neutral-800 sm:order-none sm:col-span-1 sm:self-auto">
        <div className="text-small text-neutral-600 sm:hidden">{t("activity")}</div>
        <ActivityLink
          categoryId={category.id}
          month={month}
          amount={category.activity}
          currency={currency}
        />
      </div>
      <div className="order-2 text-end sm:order-none sm:col-span-1">
        <div className="sr-only sm:hidden">{t("available")}</div>
        <MoveMoneyPopover
          categoryId={category.id}
          categoryName={category.name}
          month={month}
          currency={currency}
          available={category.available}
          cashOverspending={category.overspending}
          creditOverspending={category.creditOverspending}
          groups={categoryOptions}
          transferAvailable={transferAvailable}
          {...moveOrCover(category.available)}
        />
      </div>
    </>
  );
}

/**
 * Like YNAB, the Available amount's popover follows its sign (#399): money
 * in the category moves out ("To"); an overspent category is covered from
 * elsewhere ("From"), with the overspent amount filled in.
 */
function moveOrCover(available: number): { defaultDirection: "out" | "in"; lockDirection: true; defaultAmount?: number } {
  return available < 0
    ? { defaultDirection: "in", lockDirection: true, defaultAmount: -available }
    : { defaultDirection: "out", lockDirection: true };
}
