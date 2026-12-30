import { createInAppNotification } from "./in-app-notifications";

/** Call only AFTER a successful grant commit. Private admin distinctions stay internal. */
export async function notifyCoachBadgeAward(userId: string, badge: { title: string; isPublic: boolean }): Promise<void> {
  if (!badge.isPublic) return;
  await createInAppNotification({
    userId, kind: "badge.awarded", title: "Nouvelle distinction !",
    body: "Tu as obtenu le badge « " + badge.title + " ». Retrouve-le dans tes distinctions.",
    url: "/me/badges",
  });
}
