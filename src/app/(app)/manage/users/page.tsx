import { getFormatter, getTranslations } from "next-intl/server";
import { requireAppAdmin } from "@/lib/appAdminAccess";
import { listAppUsers } from "@/lib/appUsers";
import { AppUsersList } from "@/components/AppUsersList";
import { ManageHeader } from "@/components/ManageHeader";
import { blockUserAction, removeUserAction, startOverUserAction, unblockUserAction } from "./actions";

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

  return (
    <div className="space-y-300">
      <div className="space-y-200">
        <ManageHeader active="/manage/users" />
        <p className="text-body text-neutral-600">{t("intro")}</p>
      </div>
      <AppUsersList
        users={users.map(({ joinedAt, lastSignInAt, ...user }) => ({
          ...user,
          joined: day(joinedAt),
          lastSignIn: lastSignInAt ? day(lastSignInAt) : null,
        }))}
        blockUser={blockUserAction}
        unblockUser={unblockUserAction}
        removeUser={removeUserAction}
        startOverUser={startOverUserAction}
      />
    </div>
  );
}
