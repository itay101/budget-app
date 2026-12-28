import { redirect } from "next/navigation";

/** `/manage` opens its first tab (#358). */
export default function ManagePage() {
  redirect("/manage/invites");
}
