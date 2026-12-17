"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

/** Connected apps' Disconnect, with a second press to confirm (#278). */
export function DisconnectAppButton({
  clientId,
  name,
  disconnect,
}: {
  clientId: string;
  name: string;
  disconnect: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations("connectedApps");
  const [confirming, setConfirming] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="rounded-sm border border-neutral-300 px-3 py-1.5 text-small font-medium text-neutral-700 hover:bg-neutral-100"
      >
        {t("disconnect")}
      </button>
    );
  }

  return (
    <form
      action={(formData) => startTransition(() => disconnect(formData))}
      className="flex flex-wrap items-center gap-200"
    >
      <input type="hidden" name="clientId" value={clientId} />
      <button
        type="button"
        onClick={() => setConfirming(false)}
        className="rounded-sm px-3 py-1.5 text-small font-medium text-neutral-600 hover:bg-neutral-100"
      >
        {t("cancel")}
      </button>
      <button
        type="submit"
        disabled={isPending}
        className="rounded-sm bg-danger px-3 py-1.5 text-small font-medium text-neutral-0 disabled:opacity-60"
      >
        {t("disconnectConfirm", { name })}
      </button>
    </form>
  );
}
