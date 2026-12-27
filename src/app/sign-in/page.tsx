import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/SignInForm";
import { signInErrorKey } from "@/lib/signInErrors";

// Invite-only: there is deliberately no signup form anywhere in this app
// (see #56's locked decision). An invited collaborator's very first
// sign-in uses this exact same page/form as anyone else's — Supabase
// doesn't distinguish "new" from "returning" at this step.
// A repeated query param (e.g. ?error=a&error=b) arrives as a string[]
// rather than a string — only the first value is ever meaningful here.
function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string | string[];
    error?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const next = firstValue(params.next);
  const errorKey = signInErrorKey(firstValue(params.error));
  const t = await getTranslations("app");
  const tErrors = await getTranslations("signIn.errors");
  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center gap-300 p-400">
      <h1 className="text-h2 text-neutral-800">{t("name")}</h1>
      {errorKey && <p className="text-small text-danger">{tErrors(errorKey)}</p>}
      <SignInForm next={next} />
    </main>
  );
}
