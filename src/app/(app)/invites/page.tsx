import { getFormatter, getTranslations } from "next-intl/server";
import { requireAppAdmin } from "@/lib/appAdminAccess";
import { APP_INVITE_LINK_DAYS, listOpenAppInvites } from "@/lib/appInvites";
import { AppInvitesManager } from "@/components/AppInvitesManager";
import { cancelAppInviteAction, resendAppInviteAction, sendAppInviteAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * The App Admin's Invites page (#330, ADR 0026): send an App Invite for
 * someone to start a Budget of their own, and see, cancel or resend the
 * ones still waiting. Anyone else gets a 404.
 */
export default async function InvitesPage() {
  await requireAppAdmin();
  const [invites, t, format] = await Promise.all([
    listOpenAppInvites(),
    getTranslations("appInvites"),
    getFormatter(),
  ]);

  return (
    <div className="space-y-300">
      <div>
        <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("title")}</h1>
        <p className="text-body text-neutral-600">{t("subtitle", { days: APP_INVITE_LINK_DAYS })}</p>
      </div>
      <AppInvitesManager
        invites={invites.map((invite) => ({
          id: invite.id,
          email: invite.email,
          state: invite.state,
          until: format.dateTime(invite.expiresAt, { dateStyle: "medium" }),
        }))}
        sendInvite={sendAppInviteAction}
        cancelInvite={cancelAppInviteAction}
        resendInvite={resendAppInviteAction}
      />
    </div>
  );
}
