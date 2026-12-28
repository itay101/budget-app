import { getFormatter, getTranslations } from "next-intl/server";
import { requireAppAdmin } from "@/lib/appAdminAccess";
import { listAppUsers, startMessage, type AppUserRow } from "@/lib/appUsers";
import { ManageHeader } from "@/components/ManageHeader";

export const dynamic = "force-dynamic";

/**
 * The Manage page's Users tab (#358, ADR 0034): every User of the app, as
 * account facts only, newest sign-in first. Anyone but the App Admin gets
 * a 404.
 */
export default async function ManageUsersPage() {
  const admin = await requireAppAdmin();
  const [users, t, format] = await Promise.all([
    listAppUsers(admin.id),
    getTranslations("manage.users"),
    getFormatter(),
  ]);
  const day = (date: Date) => format.dateTime(date, { dateStyle: "medium" });

  function budgets(user: AppUserRow): string {
    const parts = [t("owned", { count: user.ownedBudgets })];
    if (user.sharedBudgets > 0) parts.push(t("shared", { count: user.sharedBudgets }));
    if (user.archivedBudgets > 0) parts.push(t("archived", { count: user.archivedBudgets }));
    return parts.join(" · ");
  }

  function start(user: AppUserRow): string {
    const message = startMessage(user.start);
    return t(`start.${message.key}`, message.values);
  }

  return (
    <div className="space-y-300">
      <div className="space-y-200">
        <ManageHeader active="/manage/users" />
        <p className="text-body text-neutral-600">{t("intro")}</p>
      </div>
      {users.length === 0 ? (
        <p className="text-body text-neutral-600">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-neutral-0">
          {users.map((user) => (
            <li key={user.id} className="space-y-200 p-300">
              <div className="flex flex-wrap items-center gap-200">
                <p className="min-w-0 truncate text-body font-medium text-neutral-800" dir="ltr">
                  {user.email}
                </p>
                {user.isYou && (
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-small font-medium text-brand-800">
                    {t("you")}
                  </span>
                )}
                {user.status === "removed" && (
                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-small font-medium text-neutral-700">
                    {t("removed")}
                  </span>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-x-300 gap-y-100 text-small sm:grid-cols-5">
                <Fact label={t("lastSignIn")} value={user.lastSignInAt ? day(user.lastSignInAt) : t("never")} />
                <Fact label={t("joined")} value={day(user.joinedAt)} />
                <Fact label={t("arrivedByLabel")} value={t(`arrivedBy.${user.arrivedBy}`)} />
                <Fact label={t("budgets")} value={budgets(user)} />
                <Fact label={t("startLabel")} value={start(user)} />
              </dl>
            </li>
          ))}
        </ul>
      )}
    </div>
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
