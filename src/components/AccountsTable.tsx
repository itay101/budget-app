"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { formatMilliunits } from "@/lib/money";
import { ACCOUNT_TYPE_GROUPS, isOnBudgetType } from "@/lib/accountTypes";
import { useServerAction } from "@/components/useServerAction";

type AccountRowData = {
  id: string;
  name: string;
  type: string;
  onBudget: boolean;
  closed: boolean;
  balance: number;
  // ADR 0007: locked once the account has any transaction.
  onBudgetLocked?: boolean;
};

const inputClass =
  "w-full rounded-sm border border-transparent bg-transparent px-1 py-0.5 text-body hover:border-neutral-200 focus:border-brand-700 focus:bg-neutral-0 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

const GRID_COLS = "md:grid-cols-[1fr_160px_90px_90px_120px]";

export function AccountsTable({
  accounts,
  currency,
  updateAccount,
}: {
  accounts: AccountRowData[];
  currency: string;
  updateAccount: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations();
  const anyOnBudgetLocked = accounts.some((a) => a.onBudgetLocked);

  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-0">
      <div
        className={`hidden gap-2 border-b border-neutral-200 bg-neutral-100 px-200 py-2 text-small font-medium uppercase tracking-wide text-neutral-600 md:grid ${GRID_COLS}`}
      >
        <div>{t("common.name")}</div>
        <div>{t("accounts.type")}</div>
        <div className="text-center">{t("accounts.onBudget")}</div>
        <div className="text-center">{t("accounts.closedColumn")}</div>
        <div className="text-end">{t("accounts.balance")}</div>
      </div>

      {anyOnBudgetLocked && (
        <p
          id="on-budget-lock-note"
          className="border-b border-neutral-100 px-200 py-2 text-small text-neutral-600"
        >
          {t("accounts.onBudgetLocked")}
        </p>
      )}

      {accounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          currency={currency}
          updateAccount={updateAccount}
        />
      ))}

      {accounts.length === 0 && (
        <div className="px-200 py-300 text-body text-neutral-600">
          {t("accounts.noAccounts")}
        </div>
      )}
    </div>
  );
}

function AccountTypeSelect({
  type,
  locked,
  onChange,
}: {
  type: string;
  locked: boolean;
  onChange: (value: string) => void;
}) {
  const t = useTranslations();
  return (
    <div className="col-span-2 md:col-span-1">
      <label className="mb-1 block text-small text-neutral-600 md:hidden">{t("accounts.type")}</label>
      <select
        aria-label={t("accounts.type")}
        value={type}
        disabled={locked}
        title={locked ? t("accounts.typeLocked") : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      >
        {ACCOUNT_TYPE_GROUPS.map(({ group, types }) => (
          <optgroup key={group} label={t(`sidebar.groups.${group}`)}>
            {types.map((value) => (
              <option key={value} value={value}>
                {t(`accountTypes.${value}`)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/**
 * Shows whether the account is on budget. The type decides it, like YNAB
 * (ADR 0050), so the box never takes a click: it follows the type select.
 */
function OnBudgetCheckbox({ checked, locked }: { checked: boolean; locked: boolean }) {
  const t = useTranslations("accounts");
  const tErrors = useTranslations("errors");
  return (
    <div className="flex items-center gap-2 md:justify-center">
      <input
        type="checkbox"
        aria-label={t("onBudget")}
        checked={checked}
        readOnly
        disabled
        title={locked ? t("onBudgetLocked") : tErrors("onBudgetFollowsType")}
        aria-describedby={locked ? "on-budget-lock-note" : undefined}
        className="h-4 w-4 rounded-sm border-neutral-200 text-brand-700 focus:ring-1 focus:ring-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <span className="text-small text-neutral-600 md:hidden">
        {t("onBudget")}
        {locked ? ` ${t("locked")}` : ""}
      </span>
    </div>
  );
}

function AccountRow({
  account,
  currency,
  updateAccount,
}: {
  account: AccountRowData;
  currency: string;
  updateAccount: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations("accounts");
  const tCommon = useTranslations("common");
  const [name, setName] = useState(account.name);
  const [type, setType] = useState(account.type);
  const { run, error } = useServerAction(updateAccount);
  const locked = Boolean(account.onBudgetLocked);

  function commit(field: string, value: string) {
    run({ accountId: account.id, [field]: value }).catch(() => {
      // error is surfaced via `error`
    });
  }

  return (
    <div
      className={`grid grid-cols-2 items-start gap-x-3 gap-y-2 border-b border-neutral-100 px-200 py-3 text-body last:border-b-0 md:items-center md:gap-2 md:py-1 ${GRID_COLS} ${account.closed ? "text-neutral-500" : ""}`}
    >
      {error && (
        <p className="col-span-2 rounded-sm bg-danger/10 px-2 py-1 text-small text-danger md:col-span-full">
          {error}
        </p>
      )}
      <input
        type="text"
        aria-label={tCommon("name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => commit("name", name)}
        className={`col-span-2 md:col-span-1 ${inputClass}`}
      />

      <AccountTypeSelect
        type={type}
        locked={locked}
        onChange={(value) => {
          if (locked) return;
          setType(value);
          commit("type", value);
        }}
      />
      <OnBudgetCheckbox
        checked={type === account.type ? account.onBudget : isOnBudgetType(type)}
        locked={locked}
      />

      <div className="flex items-center gap-2 md:justify-center">
        <input
          type="checkbox"
          aria-label={t("closedColumn")}
          defaultChecked={account.closed}
          onChange={(e) => commit("closed", String(e.target.checked))}
          className="h-4 w-4 rounded-sm border-neutral-200 text-brand-700 focus:ring-1 focus:ring-brand-700"
        />
        <span className="text-small text-neutral-600 md:hidden">{t("closedColumn")}</span>
      </div>

      <Link
        href={`/accounts/${account.id}`}
        className={
          "col-span-2 text-end font-medium hover:underline md:col-span-1 " +
          (account.balance < 0 ? "text-danger" : "text-success")
        }
      >
        {/* An isolate keeps the minus sign on the left in Hebrew (#199). */}
        <span dir="ltr">{formatMilliunits(account.balance, currency)}</span>
      </Link>
    </div>
  );
}
