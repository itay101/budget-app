import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase session cookie on every request (Supabase's
 * access tokens are short-lived; this is what keeps a signed-in user
 * signed in across page loads) and redirects a signed-out user to
 * /sign-in. Called from the root middleware.ts.
 *
 * Routes that must stay reachable while signed out — /sign-in itself,
 * the Supabase auth callback, and the cron keepalive endpoint (which
 * authenticates via CRON_SECRET, not a user session) — are excluded by
 * middleware.ts's matcher/allowlist below, not here.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request: { headers: request.headers } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: Record<string, unknown>) {
          request.cookies.set({ name, value, ...options });
          response = NextResponse.next({ request: { headers: request.headers } });
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: Record<string, unknown>) {
          request.cookies.set({ name, value: "", ...options });
          response = NextResponse.next({ request: { headers: request.headers } });
          response.cookies.set({ name, value: "", ...options });
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // /welcome is the App Invite's one-time link (#330): read signed out.
  const PUBLIC_PATHS = ["/sign-in", "/auth/callback", "/welcome"];
  const isPublicPath = PUBLIC_PATHS.some((path) =>
    request.nextUrl.pathname.startsWith(path),
  );

  if (!user && !isPublicPath) {
    const signInUrl = request.nextUrl.clone();
    signInUrl.pathname = "/sign-in";
    // Keep the query too: the consent page (#278) needs its
    // authorization_id back after sign-in.
    signInUrl.search = "";
    signInUrl.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(signInUrl);
  }

  return response;
}
