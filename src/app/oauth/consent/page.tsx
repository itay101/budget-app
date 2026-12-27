import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth";
import { API_ACCESS_LEVELS } from "@/lib/apiGrants";
import { consentPageRequest, firstSearchParam, type AuthorizationRequest } from "@/lib/oauthConsent";
import { approveApiClient, denyApiClient } from "./actions";

export const dynamic = "force-dynamic";

type Translate = Awaited<ReturnType<typeof getTranslations<"apiConsent">>>;

/**
 * The consent page (#278, ADR 0022): where Supabase's OAuth server sends
 * the browser when an API Client asks to sign a User in. Signed-out
 * visitors go through the normal sign-in first (middleware.ts keeps the
 * authorization_id), so the invite-only rule still holds. The User picks
 * Read only or Read and write, which becomes the API Grant.
 */
export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string | string[]; error?: string | string[] }>;
}) {
  const params = await searchParams;
  const [user, t] = await Promise.all([getCurrentUser(), getTranslations("apiConsent")]);
  const request = await consentPageRequest(user.id, firstSearchParam(params.authorization_id));

  if (request.kind === "redirect") redirect(request.url);
  if (request.kind === "invalid") return <InvalidRequest t={t} />;
  if (request.kind === "notAllowed") return <ClientNotAllowed client={request.clientName} t={t} />;
  return (
    <ConsentForm
      request={request}
      email={user.email}
      failed={firstSearchParam(params.error) === "1"}
      t={t}
    />
  );
}

function InvalidRequest({ t }: { t: Translate }) {
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center gap-200 p-400 text-center">
      <h1 className="text-h2 text-neutral-800">{t("invalidTitle")}</h1>
      <p className="max-w-sm text-body text-neutral-600">{t("invalidBody")}</p>
    </main>
  );
}

/** A client whose redirect URL isn't on the app's list (ADR 0033): no
 * Allow, so it can't get a grant. */
function ClientNotAllowed({ client, t }: { client: string; t: Translate }) {
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center gap-200 p-400 text-center">
      <h1 className="text-h2 text-neutral-800">{t("notAllowedTitle", { client })}</h1>
      <p className="max-w-sm text-body text-neutral-600">{t("notAllowedBody")}</p>
    </main>
  );
}

function ConsentForm({
  request,
  email,
  failed,
  t,
}: {
  request: Extract<AuthorizationRequest, { kind: "consent" }>;
  email: string;
  failed: boolean;
  t: Translate;
}) {
  const client = request.client.name;
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center p-400">
      <form className="flex w-full max-w-md flex-col gap-300 rounded-lg border border-neutral-200 bg-neutral-0 p-400 shadow-sm">
        <input type="hidden" name="authorizationId" value={request.authorizationId} />
        <div className="space-y-1">
          <h1 className="text-h2 text-neutral-800">{t("title", { client })}</h1>
          <p className="text-body text-neutral-600">{t("intro", { client, email })}</p>
          {request.client.uri && (
            <p className="text-small text-neutral-500" dir="ltr">
              {request.client.uri}
            </p>
          )}
        </div>

        <fieldset className="space-y-200">
          <legend className="mb-1 text-small font-medium text-neutral-700">{t("accessLabel")}</legend>
          {API_ACCESS_LEVELS.map((level) => (
            <label
              key={level}
              className="flex cursor-pointer items-start gap-200 rounded-sm border border-neutral-200 p-200 has-[:checked]:border-brand-700"
            >
              <input type="radio" name="access" value={level} defaultChecked={level === "READ"} className="mt-1" />
              <span>
                <span className="block text-body font-medium text-neutral-800">{t(`access.${level}`)}</span>
                <span className="block text-small text-neutral-600">{t(`accessHint.${level}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {failed && <p className="text-small text-danger">{t("failed")}</p>}

        <div className="flex flex-wrap justify-end gap-200">
          <button
            type="submit"
            formAction={denyApiClient}
            className="rounded-sm border border-neutral-300 px-3 py-2 text-body font-medium text-neutral-700 hover:bg-neutral-100"
          >
            {t("deny")}
          </button>
          <button
            type="submit"
            formAction={approveApiClient}
            className="rounded-sm bg-brand-700 px-3 py-2 text-body font-medium text-neutral-0 hover:bg-brand-800"
          >
            {t("approve")}
          </button>
        </div>
        <p className="text-small text-neutral-500">{t("revokeHint")}</p>
      </form>
    </main>
  );
}
