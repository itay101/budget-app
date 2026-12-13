"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { reportImportFailure } from "@/app/(app)/accounts/importFailureActions";
import { MAX_IMPORT_FAILURE_BYTES } from "@/lib/importFailureLimits";
import { ImportFileReadError, type ImportFileErrorCode } from "@/lib/spreadsheet";

/**
 * A read error as shown: `code` picks a translated message when the app
 * knows the failure; otherwise the reader sees `message`, the parser's own
 * text.
 */
export type ImportFileErrorState = { message: string; code: ImportFileErrorCode | "unreadable" | null };

/** The English text a failure is reported with, and the message key to show for it. */
function describeFailure(cause: unknown): ImportFileErrorState {
  if (cause instanceof ImportFileReadError) return { message: cause.message, code: cause.code };
  if (typeof cause === "string") return { message: cause, code: null };
  if (cause instanceof Error) return { message: cause.message, code: null };
  return { message: "Couldn't read that file.", code: "unreadable" };
}

/**
 * File Import's read error plus its failure reporting (#194,
 * docs/adr/0013). `fail` shows the error right away and sends the file to
 * the server in the background, where it's kept privately and filed as a
 * GitHub bug. `reported` turns true once that has gone through; it stays
 * false when reporting isn't configured.
 */
export function useImportFileError(accountId: string) {
  const [error, setError] = useState<ImportFileErrorState | null>(null);
  const [reported, setReported] = useState(false);
  // The file being handled now, so a slow report for an earlier pick
  // can't mark a later file's error as reported.
  const currentFile = useRef<File | null>(null);

  function start(file: File) {
    currentFile.current = file;
    setError(null);
    setReported(false);
  }

  function fail(file: File, cause: unknown) {
    const failure = describeFailure(cause);
    const errorMessage = failure.message;
    setError(failure);
    const formData = new FormData();
    formData.set("accountId", accountId);
    formData.set("errorMessage", errorMessage);
    formData.set("fileName", file.name);
    formData.set("fileType", file.type);
    formData.set("fileSize", String(file.size));
    // Past the server-action body limit the report would be rejected
    // outright, so a big file is reported by its metadata alone.
    if (file.size <= MAX_IMPORT_FAILURE_BYTES) formData.set("file", file);
    reportImportFailure(formData)
      .then((result) => {
        if (currentFile.current === file) setReported(result.reported);
      })
      .catch(() => {});
  }

  return { error, reported, start, fail };
}

/** The file-select step's red read error, plus the "reported" note. */
export function ImportFileError({ error, reported }: { error: ImportFileErrorState; reported: boolean }) {
  const t = useTranslations("fileImport.fileErrors");
  return (
    <>
      <p className="text-small text-danger">{error.code ? t(error.code) : error.message}</p>
      {reported && <p className="text-small text-neutral-600">{t("reported")}</p>}
    </>
  );
}
