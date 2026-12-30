import { describe, expect, it, vi, beforeEach } from "vitest";
vi.mock("./in-app-notifications", () => ({ createInAppNotification: vi.fn() }));
import { createInAppNotification } from "./in-app-notifications";
import { notifyCoachBadgeAward } from "./badge-notifications";

beforeEach(() => { vi.clearAllMocks(); });
describe("badge notifications", () => {
  it("notifies only the receiving coach with an internal link", async () => {
    await notifyCoachBadgeAward("u1", { title: "Fondateur", isPublic: true });
    expect(createInAppNotification).toHaveBeenCalledTimes(1);
    expect(createInAppNotification).toHaveBeenCalledWith({
      userId: "u1", kind: "badge.awarded", title: "Nouvelle distinction !",
      body: "Tu as obtenu le badge « Fondateur ». Retrouve-le dans tes distinctions.", url: "/me/badges",
    });
  });
  it("never notifies internal awards", async () => {
    await notifyCoachBadgeAward("u1", { title: "Interne", isPublic: false });
    expect(createInAppNotification).not.toHaveBeenCalled();
  });
});
