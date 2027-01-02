"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { useFormatError } from "@/components/useServerAction";
import { ACCOUNT_TYPE_OPTIONS, isOnBudgetType } from "@/lib/accountTypes";
import type { GettingStartedSteps, StatementStep } from "@/lib/gettingStarted";

type Option = { value: string; label: string };

const inputClass = "rounded-sm border border-neutral-300 bg-neutral-0 px-3 py-2 text-body";
const quietButton =
  "rounded-sm border border-neutral-300 px-3 py-1.5 text-small font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-60";
const primaryButton =
  "rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-neutral-0 hover:bg-brand-800 disabled:opacity-60";

/**
 * Getting started on the budget page (#332, prototype variant C): three
 * steps to a working budget, ticked from the Budget's own data. Step 1
 * has a Change sheet; step 2 is "Set up from your bank statement" (#370,
 * ADR 0038): it opens the Statement Tool, which opens the bank account and
 * its cards and suggests categories and targets, or picks up the analysis
 * saved on the Budget; adding an account by hand stays a quiet way round.
 * It's done once the Budget has an account. Step 3 is done when Ready to
 * Assign reaches zero. Hide puts it away for good.
 */
export function GettingStartedChecklist({
  budgetId,
  steps,
  statement,
  setup,
  options,
  canChangeCurrency,
  createAccount,
  updateSetup,
  hide,
}: {
  budgetId: string;
  steps: GettingStartedSteps;
  statement: StatementStep;
  setup: { name: string; currency: string; locale: string; summary: string };
  options: { currencies: Option[]; locales: Option[] };
  canChangeCurrency: boolean;
  createAccount: (formData: FormData) => Promise<{ id: string }>;
  updateSetup: (formData: FormData) => Promise<void>;
  hide: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations("gettingStarted");
  const formatError = useFormatError();
  const [open, setOpen] = useState<"setup" | "account" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const money = setup.currency === "ILS" ? "shekel" : setup.currency === "USD" ? "dollar" : "other";
  const done = [steps.budget, steps.account, steps.assigned].filter(Boolean).length;

  function run(action: (formData: FormData) => Promise<unknown>, formData: FormData, after?: () => void) {
    setError(null);
    formData.set("budgetId", budgetId);
    startTransition(async () => {
      try {
        await action(formData);
        after?.();
      } catch (err) {
        setError(formatError(err));
      }
    });
  }

  return (
    <section
      aria-labelledby="getting-started-title"
      className="space-y-200 rounded-lg border border-brand-100 bg-neutral-0 p-300"
    >
      <div className="flex flex-wrap items-start justify-between gap-200">
        <div>
          <h2 id="getting-started-title" className="text-h3 text-neutral-800">
            {t("title")}
          </h2>
          <p className="text-small text-neutral-600">{t("progress", { done, total: 3 })}</p>
        </div>
        <button
          type="button"
          disabled={isPending}
          onClick={() => run(hide, new FormData())}
          className="text-small font-medium text-neutral-600 hover:text-neutral-800 disabled:opacity-60"
        >
          {t("hide")}
        </button>
      </div>

      <ol className="space-y-200">
        <Step done={steps.budget} title={t("budgetTitle")} doneLabel={t("doneLabel")} todoLabel={t("todoLabel")}>
          <p className="text-small text-neutral-600">
            {setup.summary}{" "}
            {open !== "setup" && (
              <button
                type="button"
                onClick={() => setOpen("setup")}
                className="font-medium text-brand-700 hover:underline"
              >
                {t("change")}
              </button>
            )}
          </p>
          {open === "setup" && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                run(updateSetup, new FormData(event.currentTarget), () => setOpen(null));
              }}
              className="mt-200 grid gap-200 sm:grid-cols-3"
            >
              <label className="flex flex-col gap-1">
                <span className="text-small font-medium text-neutral-700">{t("name")}</span>
                <input name="name" required defaultValue={setup.name} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-small font-medium text-neutral-700">{t("currency")}</span>
                <select
                  name="currency"
                  defaultValue={setup.currency}
                  disabled={!canChangeCurrency}
                  className={inputClass}
                >
                  {options.currencies.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {!canChangeCurrency && <input type="hidden" name="currency" value={setup.currency} />}
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-small font-medium text-neutral-700">{t("language")}</span>
                <select name="locale" defaultValue={setup.locale} className={inputClass}>
                  {options.locales.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-small text-neutral-600 sm:col-span-3">
                {canChangeCurrency ? t("templateNote") : t("currencyLocked")}
              </p>
              <div className="flex gap-200 sm:col-span-3">
                <button type="submit" disabled={isPending} className={primaryButton}>
                  {t("save")}
                </button>
                <button type="button" onClick={() => setOpen(null)} className={quietButton}>
                  {t("cancel")}
                </button>
              </div>
            </form>
          )}
        </Step>

        <AccountStep
          steps={steps}
          statement={statement}
          formOpen={open === "account"}
          isPending={isPending}
          onOpenForm={(value) => setOpen(value ? "account" : null)}
          onCreate={(formData) => run(createAccount, formData, () => setOpen(null))}
        />


        <AssignStep steps={steps} money={money} hasAccount={!canChangeCurrency} />
      </ol>

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

function Step({
  done,
  title,
  doneLabel,
  todoLabel,
  children,
}: {
  done: boolean;
  title: string;
  doneLabel: string;
  todoLabel: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-200">
      <span
        className={`grid size-6 shrink-0 place-items-center rounded-full ${
          done ? "bg-brand-700 text-neutral-0" : "border border-neutral-300 text-transparent"
        }`}
      >
        <Icon name="check" className="text-[16px]" />
        <span className="sr-only">{done ? doneLabel : todoLabel}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-body font-medium ${done ? "text-neutral-600" : "text-neutral-800"}`}>{title}</p>
        {children}
      </div>
    </li>
  );
}

/**
 * Step 3: assign until Ready to Assign is zero, once there's an account. An
 * account opened while the statement step waits for its plan counts here.
 */
function AssignStep({
  steps,
  money,
  hasAccount,
}: {
  steps: GettingStartedSteps;
  money: "shekel" | "dollar" | "other";
  hasAccount: boolean;
}) {
  const t = useTranslations("gettingStarted");
  return (
    <Step done={steps.assigned} title={t(`assignTitle.${money}`)} doneLabel={t("doneLabel")} todoLabel={t("todoLabel")}>
      {!steps.assigned && (
        <p className="text-small text-neutral-600">
          {steps.account || hasAccount ? t(`assignHint.${money}`) : t("assignAfterAccount")}
        </p>
      )}
    </Step>
  );
}

/** The manual account form: the quiet way round the statement upload. */
function ManualAccountForm({
  isPending,
  onCreate,
  onCancel,
}: {
  isPending: boolean;
  onCreate: (formData: FormData) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("gettingStarted");
  const tTypes = useTranslations("accountTypes");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onCreate(new FormData(event.currentTarget));
      }}
      className="mt-200 grid gap-200 sm:grid-cols-3"
    >
      <label className="flex flex-col gap-1">
        <span className="text-small font-medium text-neutral-700">{t("accountName")}</span>
        <input name="name" required className={inputClass} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-small font-medium text-neutral-700">{t("accountType")}</span>
        <select name="type" defaultValue="CHECKING" className={inputClass}>
          {/* A budget starts from money it can plan with: Cash and Credit types (ADR 0050). */}
          {ACCOUNT_TYPE_OPTIONS.filter((option) => isOnBudgetType(option.value)).map((option) => (
            <option key={option.value} value={option.value}>
              {tTypes(option.value)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-small font-medium text-neutral-700">{t("balance")}</span>
        <input name="balance" type="number" step="0.01" inputMode="decimal" dir="ltr" defaultValue="0" className={inputClass} />
      </label>
      <p className="text-small text-neutral-600 sm:col-span-3">{t("balanceHint")}</p>
      <div className="flex gap-200 sm:col-span-3">
        <button type="submit" disabled={isPending} className={primaryButton}>
          {t("addAccount")}
        </button>
        <button type="button" onClick={onCancel} className={quietButton}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/**
 * Step 2, "Set up from your bank statement" (#370, ADR 0038): the upload
 * is the way in, or picking up a saved analysis; adding an account by hand
 * stays under it. Once the Budget has an account, a saved analysis can
 * still be picked up.
 */
function AccountStep({
  steps,
  statement,
  formOpen,
  isPending,
  onOpenForm,
  onCreate,
}: {
  steps: GettingStartedSteps;
  statement: StatementStep;
  formOpen: boolean;
  isPending: boolean;
  onOpenForm: (open: boolean) => void;
  onCreate: (formData: FormData) => void;
}) {
  const t = useTranslations("gettingStarted");
  const resume = statement === "resume";
  return (
    <Step done={steps.account} title={t("accountTitle")} doneLabel={t("doneLabel")} todoLabel={t("todoLabel")}>
      {!steps.account && (
        <>
          <p className="text-small text-neutral-600">{t(resume ? "statementResumeHint" : "accountHint")}</p>
          <Link href="/statements" className={`mt-200 inline-block ${primaryButton}`}>
            {t(resume ? "statementResume" : "statementUpload")}
          </Link>
          {!resume &&
            (formOpen ? (
              <ManualAccountForm isPending={isPending} onCreate={onCreate} onCancel={() => onOpenForm(false)} />
            ) : (
              <p className="mt-200 flex flex-wrap items-center gap-2 text-small text-neutral-600">
                {t("accountByHand")}
                <button type="button" onClick={() => onOpenForm(true)} className={quietButton}>
                  {t("addAccount")}
                </button>
              </p>
            ))}
        </>
      )}
      {steps.account && statement === "start" && (
        <p className="text-small text-neutral-600">
          {t("statementLaterHint")}{" "}
          <Link href="/statements" className="font-medium text-brand-700 hover:underline">
            {t("statementLater")}
          </Link>
        </p>
      )}
    </Step>
  );
}
