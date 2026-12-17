import { getFormatter, getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { connectedAppsFrom, listApiGrants } from "@/lib/apiGrants";
import { DisconnectAppButton } from "@/components/DisconnectAppButton";
import { disconnectApiClient } from "./actions";

export const dynamic = "force-dynamic";

/** Connected apps (#278, ADR 0022): the API Clients the User approved on
 * the consent page, with the access each has, and a way to disconnect. */
export default async function ConnectedAppsPage() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const [grants, supabaseGrants, t, format] = await Promise.all([
    listApiGrants(user.id),
    // Errors while the OAuth server is off in a Supabase project: then
    // only the app's own grants are listed.
    supabase.auth.oauth
      .listGrants()
      .then(({ data }) => data ?? [])
      .catch(() => []),
    getTranslations("connectedApps"),
    getFormatter(),
  ]);
  const apps = connectedAppsFrom(grants, supabaseGrants);

  return (
    <div className="space-y-300">
      <div>
        <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("title")}</h1>
        <p className="text-body text-neutral-600">{t("subtitle")}</p>
      </div>
      {apps.length === 0 ? (
        <p className="text-body text-neutral-600">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-neutral-0">
          {apps.map((app) => (
            <li key={app.clientId} className="flex flex-wrap items-center justify-between gap-200 p-300">
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-neutral-800">{app.name}</p>
                <p className="text-small text-neutral-600">
                  {app.access ? t(`access.${app.access}`) : t("noAccess")}
                  {" · "}
                  {t("connectedOn", { date: format.dateTime(app.connectedAt, { dateStyle: "medium" }) })}
                </p>
                {!app.access && <p className="text-small text-neutral-500">{t("noAccessHint")}</p>}
              </div>
              <DisconnectAppButton clientId={app.clientId} name={app.name} disconnect={disconnectApiClient} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
