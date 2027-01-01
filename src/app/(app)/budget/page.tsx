import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { intlLocale } from "@/lib/locale";
import {
  getBudgetMonthRange,
  getBudgetMonthRows,
  getCategoryDeleteInfo,
  getCurrentBudget,
} from "@/lib/budget";
import { replacementOptionsFor } from "@/lib/categoryMerge";
import {
  addMonths,
  currentBudgetMonth,
  formatBudgetMonth,
  monthLabel,
  resolveViewedMonth,
} from "@/lib/budgetMonth";
import {
  budgetTable,
  hasNoOwnCategories,
  parseQuickFilter,
  quickFilterCounts,
  underfundedBanner,
} from "@/lib/targetDisplay";
import { MonthHeader } from "@/components/MonthHeader";
import { ReadyToAssignPill } from "@/components/ReadyToAssignPill";
import { ReadyToAssignStickyAmount } from "@/components/ReadyToAssignStickyAmount";
import { ReadyToAssignProvider } from "@/components/ReadyToAssignContext";
import { AddCategoryGroupPopover } from "@/components/AddCategoryGroupPopover";
import { CategoryGroupSection } from "@/components/CategoryGroupSection";
import { HiddenCategoriesSection } from "@/components/HiddenCategoriesSection";
import { CategoryDeleteProvider } from "@/components/DeleteCategoryDialog";
import { UncategorizedNotice } from "@/components/UncategorizedNotice";
import { QuickFilterBar, UnderfundedBanner } from "@/components/BudgetQuickFilters";
import {
  createCategory,
  createCategoryGroup,
  deleteCategory,
  deleteCategoryGroup,
  moveCategory,
  moveCategoryGroup,
  removeTarget,
  renameCategory,
  renameCategoryGroup,
  setBudgeted,
  setCategoryHidden,
  setTarget,
  snoozeTarget,
  transferAvailable,
  setExpectedIncome,
  unsnoozeTarget,
  autoAssign,
  undoAutoAssign,
} from "./actions";
import { enterDueScheduledTransactions } from "../accounts/scheduledEntry";
import { createAccount } from "../accounts/actions";
import { GettingStartedChecklist } from "@/components/GettingStartedChecklist";
import { FirstAccountPrompt } from "@/components/FirstAccountPrompt";
import { BlankCategoriesPrompt } from "@/components/BlankCategoriesPrompt";
import { applyBudgetTemplate } from "./templateActions";
import {
  countAllAccounts,
  countOpenAccounts,
  gettingStartedState,
  recordGettingStartedProgress,
  savedGettingStarted,
  accountStepDone,
  savedStatementAnalysis,
  statementStep,
} from "@/lib/gettingStarted";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { LOCALES, LOCALE_NAMES } from "@/lib/locale";
import { hideGettingStartedAction, updateBudgetSetup } from "./gettingStartedActions";

const targetActions = { setTarget, removeTarget, snoozeTarget, unsnoozeTarget };

export const dynamic = "force-dynamic";

/**
 * `/budget?month=YYYY-MM` (#124). A missing or malformed month shows the
 * current UTC month; one outside the budget's navigable range redirects to
 * the nearest month in range, so the URL always matches what's shown.
 *
 * `&filter=` picks a quick filter (#171). All is the normal budget, with
 * hidden categories collapsed into their own section; every other filter
 * lists the matching categories, hidden ones included, in their real
 * groups. The Uncategorized notice, when the month has one, shows above
 * the filters under every filter (#225, #292).
 *
 * Until the Budget has an account (#369, ADR 0038), there's nothing to
 * budget yet, so the page shows only the Getting started checklist, or,
 * when that's hidden (a blank start), a prompt to add the first account:
 * no month picker, Ready to Assign, filters or category table.
 */
export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[]; filter?: string | string[] }>;
}) {
  const params = await searchParams;
  const budget = await getCurrentBudget();
  // ADR 0015: enter due Scheduled Transactions before reading any figure.
  await enterDueScheduledTransactions(budget.id);
  const current = currentBudgetMonth();
  const range = await getBudgetMonthRange(budget.id);

  const viewed = resolveViewedMonth(params.month, range, current);
  if ("redirectTo" in viewed) {
    redirect(`/budget?month=${formatBudgetMonth(viewed.redirectTo)}`);
  }
  const { month } = viewed;
  const monthKey = formatBudgetMonth(month);
  const [t, tNav, tTable, locale] = await Promise.all([
    getTranslations("monthHeader"),
    getTranslations("nav"),
    getTranslations("budget.table"),
    getLocale(),
  ]);
  const formatLocale = intlLocale(locale);

  // Every account counts, closed ones too: a Budget that has had one keeps
  // its page, and the Change sheet keeps its currency fixed (#369).
  const allAccounts = await countAllAccounts(budget.id);
  const hasAccount = allAccounts > 0;

  const deleteInfo = getCategoryDeleteInfo(budget.id);
  const {
    groups,
    categoryOptions,
    hiddenCategories,
    totals,
    readyToAssign,
    nextMonthWarning,
    autoAssignCategories,
    autoAssignLimit,
    uncategorized,
    monthSummary,
  } = await getBudgetMonthRows(budget.id, month, current);
  const categoryDelete = {
    deleteCategory,
    currency: budget.currency,
    info: await deleteInfo,
    replacementOptions: replacementOptionsFor(categoryOptions, new Set(hiddenCategories.map((c) => c.id))),
  };

  // Getting started (#332): only on the current month, and only while the
  // Budget's checklist isn't hidden. Each step is saved the first time it's
  // done, so progress persists; once all three are done it hides itself
  // for good, so new income next month doesn't bring it back.
  let gettingStarted = null;
  if (budget.gettingStartedHiddenAt === null && monthKey === formatBudgetMonth(current)) {
    const openAccounts = await countOpenAccounts(budget.id);
    const state = gettingStartedState({
      saved: savedGettingStarted(budget),
      openAccounts,
      readyToAssign: readyToAssign.total,
    });
    await recordGettingStartedProgress(budget.id, state);
    if (!state.allDone) {
      const [tStart, analysis] = await Promise.all([
        getTranslations("gettingStarted"),
        savedStatementAnalysis(budget.id),
      ]);
      const statement = statementStep(analysis);
      const currencyNames = new Intl.DisplayNames([formatLocale], { type: "currency" });
      const languageNames = new Intl.DisplayNames([formatLocale], { type: "language" });
      gettingStarted = {
        steps: { ...state.steps, account: accountStepDone(state.steps.account, statement) },
        statement,
        canChangeCurrency: !hasAccount,
        setup: {
          name: budget.name,
          currency: budget.currency,
          locale,
          summary: tStart("summary", {
            currency: currencyNames.of(budget.currency) ?? budget.currency,
            language: languageNames.of(locale) ?? locale,
          }),
        },
        options: {
          currencies: CURRENCY_OPTIONS.map((option) => ({
            value: option.code,
            label: `${currencyNames.of(option.code) ?? option.name} (${option.code})`,
          })),
          locales: LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] })),
        },
      };
    }
  }

  const filter = parseQuickFilter(params.filter);
  const allRows = [...groups.flatMap((group) => group.categories), ...hiddenCategories];
  const table = budgetTable(filter, groups, hiddenCategories);

  return (
    <div className="space-y-300">
      <ReadyToAssignProvider
        total={readyToAssign.total}
        autoAssign={{ categories: autoAssignCategories, limit: autoAssignLimit, run: autoAssign, undo: undoAutoAssign }}
      >
        <h1 className="text-h2 text-neutral-800 sm:text-h1">{tNav("budget")}</h1>

        {gettingStarted && (
          <GettingStartedChecklist
            budgetId={budget.id}
            {...gettingStarted}
            createAccount={createAccount}
            updateSetup={updateBudgetSetup}
            hide={hideGettingStartedAction}
          />
        )}

        {!hasAccount && !gettingStarted && <FirstAccountPrompt createAccount={createAccount} currency={budget.currency} />}

        {hasAccount && (
          <>
            {/* Sticky month toolbar (#136): under the mobile top bar on phones,
                edge to edge there; at the top of the page from md up. A small copy
                of Ready to Assign appears at its end once the card below scrolls
                under it. */}
            <div className="sticky top-mobile-nav z-10 -mx-200 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-y border-neutral-200 bg-neutral-100/95 px-200 py-1 backdrop-blur-sm md:top-0 md:mx-0 md:rounded-lg md:border md:bg-neutral-0/95 md:px-2">
              <MonthHeader
                month={monthKey}
                current={formatBudgetMonth(current)}
                first={formatBudgetMonth(range.first)}
                last={formatBudgetMonth(range.last)}
                intlLocale={formatLocale}
                labels={{
                  previousMonth: t("previousMonth"),
                  nextMonth: t("nextMonth"),
                  chooseMonth: t("chooseMonth"),
                  previousYear: t("previousYear"),
                  nextYear: t("nextYear"),
                  backToCurrent: t("backTo", { month: monthLabel(current, "short", formatLocale) }),
                }}
              />
              <div className="ms-auto">
                <ReadyToAssignStickyAmount state={readyToAssign.state} total={readyToAssign.total} currency={budget.currency} />
              </div>
            </div>

            {/* The Ready to Assign card (#292): the page's main figure, above
                the banner and filters. It opens the drawer. */}
            <ReadyToAssignPill
              breakdown={readyToAssign}
              currency={budget.currency}
              month={monthKey}
              categoryOptions={categoryOptions}
              transferAvailable={transferAvailable}
              setExpectedIncome={setExpectedIncome}
              monthName={monthLabel(month, "long", formatLocale)}
              nextMonthName={monthLabel(addMonths(month, 1), "long", formatLocale)}
              previousMonthName={monthLabel(addMonths(month, -1), "long", formatLocale)}
              isPast={month.getTime() < current.getTime()}
              nextMonthWarning={nextMonthWarning}
              summary={monthSummary}
            />

            <div className="space-y-200">
              {/* Uncategorized money, as a notice rather than a table group
                  (#292). Shown under every quick filter. */}
              <UncategorizedNotice row={uncategorized} month={monthKey} currency={budget.currency} />
              <UnderfundedBanner
                totals={totals}
                counts={underfundedBanner(allRows)}
                month={monthKey}
                filter={filter}
                currency={budget.currency}
              />
              <QuickFilterBar counts={quickFilterCounts(allRows)} month={monthKey} filter={filter} />
            </div>

            <CategoryDeleteProvider value={categoryDelete}>
              <div className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-0">
                <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-100 px-200 py-2 text-small font-medium uppercase tracking-wide text-neutral-600 sm:grid sm:grid-cols-budget lg:grid-cols-budget-targets lg:gap-x-4">
                  <div className="flex items-center gap-2">
                    <span>{tTable("category")}</span>
                    <AddCategoryGroupPopover createCategoryGroup={createCategoryGroup} />
                  </div>
                  <div className="hidden lg:block">{tTable("targetColumn", { month: monthLabel(month, "short", formatLocale) })}</div>
                  <div className="hidden text-end sm:block">{tTable("budgeted")}</div>
                  <div className="hidden text-end sm:block">{tTable("activity")}</div>
                  <div className="hidden text-end sm:block">{tTable("available")}</div>
                </div>

                {table.groups.map((group) => (
                  <CategoryGroupSection
                    key={group.id}
                    groupId={group.id}
                    groupName={group.name}
                    month={monthKey}
                    currency={budget.currency}
                    isEmpty={group.isEmpty}
                    locked={group.locked}
                    createCategory={createCategory}
                    renameCategoryGroup={renameCategoryGroup}
                    renameCategory={renameCategory}
                    deleteCategoryGroup={deleteCategoryGroup}
                    moveCategory={moveCategory}
                    moveCategoryGroup={moveCategoryGroup}
                    groupIds={table.groups.map((g) => g.id)}
                    setBudgeted={setBudgeted}
                    setCategoryHidden={setCategoryHidden}
                    transferAvailable={transferAvailable}
                    targetActions={targetActions}
                    categoryOptions={categoryOptions}
                    categories={group.categories}
                  />
                ))}

                <CategoryTableEmpty
                  blank={hasNoOwnCategories(filter, groups, hiddenCategories)}
                  emptyMessage={table.emptyMessage}
                  month={monthLabel(month, "long", formatLocale)}
                  budgetId={budget.id}
                />

                {table.hiddenSection.length > 0 && (
                  <HiddenCategoriesSection
                    month={monthKey}
                    currency={budget.currency}
                    renameCategory={renameCategory}
                    setBudgeted={setBudgeted}
                    setCategoryHidden={setCategoryHidden}
                    transferAvailable={transferAvailable}
                    targetActions={targetActions}
                    categoryOptions={categoryOptions}
                    categories={table.hiddenSection}
                  />
                )}
              </div>
            </CategoryDeleteProvider>
          </>
        )}
      </ReadyToAssignProvider>
    </div>
  );
}

/**
 * What the category table shows when it has no rows: on a budget with no
 * categories of its own, the template gallery (#371, ADR 0040); otherwise
 * the table's own empty line, if the filter left nothing.
 */
async function CategoryTableEmpty({
  blank,
  emptyMessage,
  month,
  budgetId,
}: {
  blank: boolean;
  emptyMessage: "noGroups" | "noMatches" | null;
  month: string;
  budgetId: string;
}) {
  if (blank) return <BlankCategoriesPrompt budgetId={budgetId} applyBudgetTemplate={applyBudgetTemplate} />;
  if (!emptyMessage) return null;
  const tTable = await getTranslations("budget.table");
  return <div className="px-200 py-300 text-body text-neutral-600">{tTable(emptyMessage, { month })}</div>;
}
