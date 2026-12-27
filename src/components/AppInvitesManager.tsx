"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { inlineErrorText, useFormatError } from "@/components/useServerAction";
import type { InlineActionError } from "@/lib/userErrorInfo";

type InviteRow = { id: string; email: string; state: "pending" | "expired"; until: string };
type LinkResult = { link?: string; email?: string; error?: InlineActionError };

const buttonClass =
  "rounded-sm border border-neutral-300 px-3 py-1.5 text-small font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-60";

/**
 * The Invites page's form, the one-time link to copy after a send, and
 * the list of App Invites still waiting, each with Resend and Cancel
 * (#330). Cancel asks for a second press, as Disconnect does.
 */
export function AppInvitesManager({
  invites,
  sendInvite,
  cancelInvite,
  resendInvite,
}: {
  invites: InviteRow[];
  sendInvite: (formData: FormData) => Promise<LinkResult>;
  cancelInvite: (formData: FormData) => Promise<void>;
  resendInvite: (formData: FormData) => Promise<LinkResult>;
}) {
  const t = useTranslations("appInvites");
  const formatError = useFormatError();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; link: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<LinkResult | void>, onSent?: () => void) {
    setPending(key);
    setError(null);
    setCopied(false);
    try {
      const result = await action();
      if (result?.error) {
        setError(inlineErrorText(result.error, formatError));
      } else if (result?.link && result.email) {
        setSent({ email: result.email, link: result.link });
        onSent?.();
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setPending(null);
    }
  }

  function withField(name: string, value: string): FormData {
    const formData = new FormData();
    formData.set(name, value);
    return formData;
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-300">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run("send", () => sendInvite(withField("email", email)), () => setEmail(""));
        }}
        className="flex flex-wrap items-end gap-200 rounded-lg border border-neutral-200 bg-neutral-0 p-300"
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-small font-medium text-neutral-700">{t("emailLabel")}</span>
          <input
            type="email"
            name="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="rounded-sm border border-neutral-300 px-3 py-2 text-body"
          />
        </label>
        <button
          type="submit"
          disabled={pending !== null}
          className="rounded-sm bg-brand-700 px-3 py-2 text-body font-medium text-neutral-0 hover:bg-brand-800 disabled:opacity-60"
        >
          {pending === "send" ? t("sending") : t("send")}
        </button>
      </form>

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}

      {sent && (
        <div role="status" className="space-y-200 rounded-lg border border-brand-100 bg-brand-50 p-300">
          <p className="text-body text-neutral-800">{t("sent", { email: sent.email })}</p>
          <div className="flex flex-wrap items-center gap-200">
            <input
              readOnly
              dir="ltr"
              value={sent.link}
              aria-label={t("linkLabel")}
              onFocus={(event) => event.target.select()}
              className="min-w-0 flex-1 rounded-sm border border-neutral-300 bg-neutral-0 px-3 py-2 text-small text-neutral-700"
            />
            <button type="button" onClick={() => void copyLink(sent.link)} className={buttonClass}>
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
          <p className="text-small text-neutral-600">{t("linkHint")}</p>
        </div>
      )}

      <section className="space-y-200">
        <h2 className="text-h3 text-neutral-800">{t("waiting")}</h2>
        {invites.length === 0 ? (
          <p className="text-body text-neutral-600">{t("empty")}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-neutral-0">
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-200 p-300">
                <div className="min-w-0">
                  <p className="truncate text-body font-medium text-neutral-800" dir="ltr">
                    {invite.email}
                  </p>
                  <p className={`text-small ${invite.state === "expired" ? "text-warning" : "text-neutral-600"}`}>
                    {invite.state === "expired" ? t("expired") : t("worksUntil", { date: invite.until })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-200">
                  {confirmingCancel === invite.id ? (
                    <>
                      <button type="button" onClick={() => setConfirmingCancel(null)} className={buttonClass}>
                        {t("keep")}
                      </button>
                      <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() =>
                          void run(`cancel-${invite.id}`, async () => {
                            await cancelInvite(withField("inviteId", invite.id));
                            setConfirmingCancel(null);
                            setSent((current) => (current?.email === invite.email ? null : current));
                          })
                        }
                        className="rounded-sm bg-danger px-3 py-1.5 text-small font-medium text-neutral-0 disabled:opacity-60"
                      >
                        {t("cancelConfirm", { email: invite.email })}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={pending !== null}
                        onClick={() => void run(`resend-${invite.id}`, () => resendInvite(withField("inviteId", invite.id)))}
                        className={buttonClass}
                      >
                        {pending === `resend-${invite.id}` ? t("sending") : t("resend")}
                      </button>
                      <button type="button" onClick={() => setConfirmingCancel(invite.id)} className={buttonClass}>
                        {t("cancel")}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
