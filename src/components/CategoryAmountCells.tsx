import { useTranslations } from "next-intl";
import { milliunitsToNumber } from "@/lib/money";
import { MoneyInput } from "@/components/MoneyInput";
import { MoveMoneyPopover } from "@/components/MoveMoneyPopover";
import { Icon } from "@/components/Icon";
import { ActivityLink } from "@/components/ActivityLink";

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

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
        className="col-span-2 sm:col-span-1 sm:flex sm:items-center sm:justify-end sm:gap-1"
      >
        <input type="hidden" name="categoryId" value={category.id} />
        <input type="hidden" name="month" value={month} />
        <label className="mb-1 block text-small text-neutral-600 sm:hidden">
          {t("budgeted")}
        </label>
        <div className="flex items-center gap-1">
          <MoneyInput
            name="amount"
            currency={currency}
            defaultValue={milliunitsToNumber(category.budgeted)}
            className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-end text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700 sm:w-24"
          />
          <button
            type="submit"
            className="rounded-sm px-1.5 py-1 text-small text-brand-700 hover:bg-brand-700/10"
            title={tCommon("save")}
          >
            <Icon name="check" label={tCommon("save")} />
          </button>
        </div>
      </form>
      <div className="text-neutral-800 sm:col-span-1 sm:text-end">
        <div className="text-small text-neutral-600 sm:hidden">{t("activity")}</div>
        <ActivityLink
          categoryId={category.id}
          month={month}
          amount={category.activity}
          currency={currency}
        />
      </div>
      <div className="sm:col-span-1 sm:text-end">
        <div className="text-small text-neutral-600 sm:hidden">{t("available")}</div>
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
        />
      </div>
    </>
  );
}
