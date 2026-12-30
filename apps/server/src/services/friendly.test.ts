import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { prisma } from "../prisma";
import { invite, join, history } from "./friendly";

async function coach() {
  const user = await prisma.user.create({
    data: {
      coachName: "Coach",
      email: randomUUID() + "@friendly.test",
      passwordHash: "fixture",
    },
  });
  return prisma.team.create({
    data: { name: "Team", ownerId: user.id, roster: "human" },
  });
}

describe.runIf(process.env.MATCH_SHEET_DB_TEST === "1")(
  "friendly invitations",
  () => {
    it("only lets one other owner claim an invitation", async () => {
      vi.stubEnv("FEATURE_FLAGS_FORCE_ENABLED", "true");
      try {
        const home = await coach(),
          away = await coach(),
          other = await coach();
        await expect(invite(home.ownerId, away.id)).rejects.toThrow();
        const offer = await invite(home.ownerId, home.id);
        await expect(
          join(home.ownerId, home.id, offer.token),
        ).rejects.toThrow();
        await expect(
          join(other.ownerId, away.id, offer.token),
        ).rejects.toThrow();
        const claims = await Promise.allSettled(
          [away, other].map((t) => join(t.ownerId, t.id, offer.token)),
        );
        expect(claims.filter((c) => c.status === "fulfilled")).toHaveLength(1);
        expect(JSON.stringify(await history(home.ownerId))).not.toContain(
          offer.token,
        );
        expect(
          await history(
            claims[0].status === "fulfilled" ? other.ownerId : away.ownerId,
          ),
        ).toHaveLength(0);
        await expect(
          join(away.ownerId, away.id, offer.token),
        ).rejects.toThrow();
        const expired = await invite(home.ownerId, home.id);
        await prisma.friendlyFixture.update({
          where: { id: expired.id },
          data: { expiresAt: new Date(0) },
        });
        await expect(
          join(away.ownerId, away.id, expired.token),
        ).rejects.toThrow();
      } finally {
        vi.unstubAllEnvs();
      }
    });
  },
);
