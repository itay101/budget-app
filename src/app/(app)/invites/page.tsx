import { redirect } from "next/navigation";

/** The Invites page moved under Manage (#358); old links still land there. */
export default function InvitesPage() {
  redirect("/manage/invites");
}
