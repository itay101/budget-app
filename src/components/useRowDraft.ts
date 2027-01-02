import { useState } from "react";
import { rebaseRowDraft, sameRowDraft, type RowDraft } from "@/lib/transactionDraft";

/**
 * A register row's edit. `committed` is what's saved (the summary row shows
 * it and Cancel returns to it), `draft` is what's in the inputs.
 *
 * `saved` is the row as the server last sent it. When that changes, from a
 * Collaborator's edit or another part of the page, `committed` follows and
 * so does every field of `draft` the user hasn't touched.
 */
export function useRowDraft(saved: RowDraft) {
  const [state, setState] = useState({ server: saved, committed: saved, draft: saved });

  // Adjusted while rendering, so the old values are never shown.
  if (!sameRowDraft(saved, state.server)) {
    setState((s) =>
      sameRowDraft(saved, s.server)
        ? s
        : { server: saved, committed: saved, draft: rebaseRowDraft(s.draft, s.committed, saved) },
    );
  }

  function patch(fields: Partial<RowDraft> | ((draft: RowDraft) => RowDraft)) {
    setState((s) => ({
      ...s,
      draft: typeof fields === "function" ? fields(s.draft) : { ...s.draft, ...fields },
    }));
  }

  function reset() {
    setState((s) => ({ ...s, draft: s.committed }));
  }

  /**
   * Call before sending `draft` to the server; call the result once it's
   * saved. The refreshed row can arrive before or after that: if it already
   * has, its values win over what was sent, since the server may have
   * stored them differently.
   */
  function startSave(): () => void {
    const { draft: sent, server: serverWhenSent } = state;
    return () =>
      setState((s) =>
        s.server === serverWhenSent
          ? { ...s, committed: sent }
          : { ...s, committed: s.server, draft: rebaseRowDraft(s.draft, sent, s.server) },
      );
  }

  return {
    committed: state.committed,
    draft: state.draft,
    isDirty: !sameRowDraft(state.draft, state.committed),
    patch,
    reset,
    startSave,
  };
}
