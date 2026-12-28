import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The Manage page's Users tab (#358, ADR 0034): every User of the app, as
 * account facts only. The App Admin sees how many Budgets someone owns and
 * shares and where they stand in Getting started, never a Budget's name,
 * amounts or transactions.
 */

/** How someone came into the app, as far as the data still shows it. */
export type ArrivedBy =
  /** They used an App Invite's link or email (ADR 0026). */
  | "appInvite"
  /** They collaborate on someone else's Budget (a Collaborator Invite). */
  | "sharedBudget"
  /** Neither: the app's first owner, or someone from before App Invites. */
  | "other";

/** Where someone stands in onboarding (#313): the start question, then the checklist. */
export type StartProgress =
  /** They own no Budget that isn't an archive: the start question is still ahead. */
  | { kind: "noBudget" }
  /** Every Getting started step is done. */
  | { kind: "done" }
  /** The checklist is hidden before every step was done. */
  | { kind: "hidden"; done: number }
  /** The checklist is showing, with `done` of GETTING_STARTED_STEPS steps ticked. */
  | { kind: "inProgress"; done: number };

export type AppUserStatus = "active" | "blocked" | "removed";

/** The Getting started steps (src/lib/gettingStarted.ts): budget, account, assigned. */
const GETTING_STARTED_STEPS = 3;

export type AppUserRow = {
  id: string;
  email: string;
  joinedAt: Date;
  /** From Supabase Auth; null when they never signed in or were removed. */
  lastSignInAt: Date | null;
  arrivedBy: ArrivedBy;
  /** Budgets they own that are neither deleted nor archived. */
  ownedBudgets: number;
  /** Budgets they own that are archives (a Fresh Start, or starting over). */
  archivedBudgets: number;
  /** Other people's Budgets they collaborate on, archives left out. */
  sharedBudgets: number;
  start: StartProgress;
  status: AppUserStatus;
  /** Whether this row is the App Admin looking at the page. */
  isYou: boolean;
};

type OwnedBudgetFacts = {
  archivedAt: Date | null;
  createdAt: Date;
  gettingStartedHiddenAt: Date | null;
  gettingStartedAccountAt: Date | null;
  gettingStartedAssignedAt: Date | null;
};

export function arrivedBy({
  usedAppInvite,
  sharedBudgets,
}: {
  usedAppInvite: boolean;
  sharedBudgets: number;
}): ArrivedBy {
  if (usedAppInvite) return "appInvite";
  if (sharedBudgets > 0) return "sharedBudget";
  return "other";
}

/**
 * Getting started progress, read from the newest Budget they own that
 * isn't an archive, as its saved ticks stand (the checklist saves a step
 * the first time the budget page shows it done). The "budget" step is
 * always done once that Budget exists.
 */
export function startProgress(ownedBudgets: readonly OwnedBudgetFacts[]): StartProgress {
  const current = ownedBudgets
    .filter((budget) => budget.archivedAt === null)
    .reduce<OwnedBudgetFacts | null>(
      (newest, budget) => (newest === null || budget.createdAt > newest.createdAt ? budget : newest),
      null,
    );
  if (current === null) return { kind: "noBudget" };
  const done =
    1 + (current.gettingStartedAccountAt !== null ? 1 : 0) + (current.gettingStartedAssignedAt !== null ? 1 : 0);
  if (done === GETTING_STARTED_STEPS) return { kind: "done" };
  if (current.gettingStartedHiddenAt !== null) return { kind: "hidden", done };
  return { kind: "inProgress", done };
}

/** A removed account reads as removed even if it was blocked first. */
export function appUserStatus(user: { deactivatedAt: Date | null; blockedAt: Date | null }): AppUserStatus {
  if (user.deactivatedAt) return "removed";
  if (user.blockedAt) return "blocked";
  return "active";
}

/** The `manage.users.start.*` message for a user's progress, and its values. */
export function startMessage(start: StartProgress): { key: StartProgress["kind"]; values: Record<string, number> } {
  if (start.kind === "hidden" || start.kind === "inProgress") {
    return { key: start.kind, values: { done: start.done, total: GETTING_STARTED_STEPS } };
  }
  return { key: start.kind, values: {} };
}

/** Newest sign-in first; people who never signed in last, newest joiners first among them. */
export function compareAppUsers(a: AppUserRow, b: AppUserRow): number {
  const aTime = a.lastSignInAt?.getTime() ?? null;
  const bTime = b.lastSignInAt?.getTime() ?? null;
  if (aTime !== bTime) {
    if (aTime === null) return 1;
    if (bTime === null) return -1;
    return bTime - aTime;
  }
  return b.joinedAt.getTime() - a.joinedAt.getTime();
}

const AUTH_PAGE_SIZE = 1000;

/** Every Supabase Auth user's last sign-in, by user id. */
async function lastSignIns(): Promise<Map<string, Date>> {
  const admin = createAdminClient();
  const result = new Map<string, Date>();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: AUTH_PAGE_SIZE });
    if (error) throw new Error(`Failed to list auth users: ${error.message}`);
    for (const user of data.users) {
      if (user.last_sign_in_at) result.set(user.id, new Date(user.last_sign_in_at));
    }
    if (data.users.length < AUTH_PAGE_SIZE) return result;
  }
}

/** The Users tab's rows, for the App Admin whose id is `adminId`. */
export async function listAppUsers(adminId: string): Promise<AppUserRow[]> {
  const [users, usedInvites, signIns] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        createdAt: true,
        deactivatedAt: true,
        blockedAt: true,
        ownedBudgets: {
          where: { deleted: false },
          select: {
            archivedAt: true,
            createdAt: true,
            gettingStartedHiddenAt: true,
            gettingStartedAccountAt: true,
            gettingStartedAssignedAt: true,
          },
        },
        // An archive keeps its Collaborators' rows (ADR 0030), so counting
        // it too would show one shared budget twice after a Fresh Start.
        memberships: { where: { budget: { deleted: false, archivedAt: null } }, select: { id: true } },
      },
    }),
    prisma.appInvite.findMany({ where: { usedAt: { not: null } }, select: { email: true } }),
    lastSignIns(),
  ]);
  const usedInviteEmails = new Set(usedInvites.map((invite) => invite.email.toLowerCase()));

  return users
    .map((user): AppUserRow => {
      const removed = user.deactivatedAt !== null;
      return {
        id: user.id,
        email: user.email,
        joinedAt: user.createdAt,
        lastSignInAt: removed ? null : (signIns.get(user.id) ?? null),
        arrivedBy: arrivedBy({
          usedAppInvite: usedInviteEmails.has(user.email.toLowerCase()),
          sharedBudgets: user.memberships.length,
        }),
        ownedBudgets: user.ownedBudgets.filter((budget) => budget.archivedAt === null).length,
        archivedBudgets: user.ownedBudgets.filter((budget) => budget.archivedAt !== null).length,
        sharedBudgets: user.memberships.length,
        start: startProgress(user.ownedBudgets),
        status: appUserStatus(user),
        isYou: user.id === adminId,
      };
    })
    .sort(compareAppUsers);
}
