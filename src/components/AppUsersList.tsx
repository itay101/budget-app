import { useTranslations } from "next-intl";
import { startMessage, type AppUserRow } from "@/lib/appUsers";
import { UserRowActions } from "@/components/UserRowActions";
import type { InlineActionError } from "@/lib/userErrorInfo";

/** A Users tab row as the list shows it: the dates already formatted for the reader. */
export type AppUserView = Omit<AppUserRow, "joinedAt" | "lastSignInAt"> & {
  joined: string;
  lastSignIn: string | null;
};

type Action = (formData: FormData) => Promise<{ error?: InlineActionError }>;

const badgeClass = "rounded-full px-2 py-0.5 text-small font-medium";

/**
 * The Manage page's list of users (#359-#362, ADR 0034): account facts
 * only, and each row's actions. Removed accounts have none; the App
 * Admin's own row has only Start over.
 */
export function AppUsersList({
  users,
  blockUser,
  unblockUser,
  removeUser,
  startOverUser,
}: {
  users: readonly AppUserView[];
  blockUser: Action;
  unblockUser: Action;
  removeUser: Action;
  startOverUser: Action;
}) {
  const t = useTranslations("manage.users");

  function budgets(user: AppUserView): string {
    const parts = [t("owned", { count: user.ownedBudgets })];
    if (user.sharedBudgets > 0) parts.push(t("shared", { count: user.sharedBudgets }));
    if (user.archivedBudgets > 0) parts.push(t("archived", { count: user.archivedBudgets }));
    return parts.join(" · ");
  }

  function start(user: AppUserView): string {
    const message = startMessage(user.start);
    return t(`start.${message.key}`, message.values);
  }

  if (users.length === 0) return <p className="text-body text-neutral-600">{t("empty")}</p>;

  return (
    <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-neutral-0">
      {users.map((user) => (
        <li key={user.id} className="space-y-200 p-300">
          <div className="flex flex-wrap items-start justify-between gap-200">
            <div className="flex min-w-0 flex-wrap items-center gap-200">
              <p className="min-w-0 truncate text-body font-medium text-neutral-800" dir="ltr">
                {user.email}
              </p>
              {user.isYou && <span className={`${badgeClass} bg-brand-50 text-brand-800`}>{t("you")}</span>}
              {user.status === "removed" && (
                <span className={`${badgeClass} bg-neutral-100 text-neutral-700`}>{t("removed")}</span>
              )}
              {user.status === "blocked" && (
                <span className={`${badgeClass} bg-danger/10 text-danger`}>{t("blocked")}</span>
              )}
            </div>
            {user.status !== "removed" && (
              <UserRowActions
                userId={user.id}
                email={user.email}
                status={user.status}
                isYou={user.isYou}
                ownedBudgets={user.ownedBudgets}
                blockUser={blockUser}
                unblockUser={unblockUser}
                removeUser={removeUser}
                startOverUser={startOverUser}
              />
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-300 gap-y-100 text-small sm:grid-cols-5">
            <Fact label={t("lastSignIn")} value={user.lastSignIn ?? t("never")} />
            <Fact label={t("joined")} value={user.joined} />
            <Fact label={t("arrivedByLabel")} value={t(`arrivedBy.${user.arrivedBy}`)} />
            <Fact label={t("budgets")} value={budgets(user)} />
            <Fact label={t("startLabel")} value={start(user)} />
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="text-neutral-800">{value}</dd>
    </div>
  );
}
