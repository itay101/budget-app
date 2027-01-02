import { redirect } from "next/navigation";

/**
 * All Accounts replaced the Accounts page (ADR 0055): each account is
 * edited from its pencil in the sidebar. The address stays so old links
 * and bookmarks still land somewhere useful.
 */
export default function AccountsPage() {
  redirect("/accounts/all");
}
