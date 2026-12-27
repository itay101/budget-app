import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { welcomeInviteFor } from "@/lib/appInvites";
import { SignInForm } from "@/components/SignInForm";

export const dynamic = "force-dynamic";

/**
 * Where an App Invite's one-time link lands (#330, #323): who invited them
 * and both ways to sign in. The page is open to signed-out visitors; the
 * sign-in gate still decides who gets in, and the invite email already
 * marked this person as invited. A used, cancelled or expired link only
 * says so.
 */
export default async function WelcomePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite, t, tApp] = await Promise.all([
    welcomeInviteFor(token),
    getTranslations("welcome"),
    getTranslations("app"),
  ]);

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center gap-300 p-400">
      <p className="text-h3 font-bold text-neutral-800">{tApp("name")}</p>
      {invite.state === "pending" ? (
        <>
          <div className="flex max-w-sm flex-col gap-100 text-center">
            <h1 className="text-h2 text-neutral-800">{t("title")}</h1>
            <p className="text-body text-neutral-600">
              {t.rich("invitedBy", {
                inviter: invite.inviterEmail,
                strong: (chunks) => <strong className="font-medium text-neutral-800">{chunks}</strong>,
              })}
            </p>
            <p className="text-small text-neutral-600">
              {t.rich("signInAs", {
                email: invite.email,
                strong: (chunks) => (
                  <strong className="font-medium text-neutral-800" dir="ltr">
                    {chunks}
                  </strong>
                ),
              })}
            </p>
          </div>
          <SignInForm defaultEmail={invite.email} />
        </>
      ) : (
        <div className="flex max-w-sm flex-col gap-200 text-center">
          <h1 className="text-h2 text-neutral-800">{t(`${invite.state}.title`)}</h1>
          <p className="text-body text-neutral-600">{t(`${invite.state}.body`)}</p>
          <Link href="/sign-in" className="text-body font-medium text-brand-700 hover:underline">
            {t("goToSignIn")}
          </Link>
        </div>
      )}
    </main>
  );
}
