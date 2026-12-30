import { describe, expect, it } from "vitest";
import { badgeCreateSchema, badgeUpdateSchema, badgeGrantSchema } from "./badge.schemas";

describe("badge schemas", () => {
  it("creates a safe slug with default attributes", () => {
    expect(badgeCreateSchema.parse({ title: " Soutien fondateur ", slug: "soutien-fondateur" })).toMatchObject({
      title: "Soutien fondateur", color: "#C89B3C", isPublic: true, archived: false, rarity: "common", discoverable: true,
    });
  });
  it("rejects unsafe and unknown values", () => {
    for (const input of [
      { title: "A", slug: "invalid slug" },
      { title: "A", slug: "badge", color: "red; background: url(x)" },
      { title: "A", slug: "badge", isPublic: "false" },
      { title: "A", slug: "badge", awardedById: "forged" },
      { title: "A", slug: "badge", rarity: "impossible" },
      { title: "A", slug: "badge", discoverable: "false" },
    ]) expect(badgeCreateSchema.safeParse(input).success).toBe(false);
  });
  it("patches only supplied fields and forbids slug changes", () => {
    expect(badgeUpdateSchema.parse({ title: "New" })).toEqual({ title: "New" });
    expect(badgeUpdateSchema.safeParse({ slug: "new" }).success).toBe(false);
  });
  it("validates expiry and rejects forged attribution sources", () => {
    expect(badgeGrantSchema.safeParse({ expiresAt: "2000-01-01T00:00:00.000Z" }).success).toBe(false);
    expect(badgeGrantSchema.safeParse({ expiresAt: "2099-01-01T00:00:00.000Z" }).success).toBe(true);
    expect(badgeGrantSchema.safeParse({ source: "kofi" }).success).toBe(false);
  });
});
