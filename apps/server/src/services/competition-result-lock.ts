import {
  inPrismaTransaction,
  isPrismaTransactionActive,
} from "../lib/prisma-transaction-context";
import { prisma } from "../prisma";

export async function withCompetitionResultLock<T>(
  kind: "league" | "cup",
  pairingId: string,
  apply: () => Promise<T>,
): Promise<T> {
  return inPrismaTransaction(prisma, async (transactional) => {
    if (transactional) {
      const pairing =
        kind === "league" ? prisma.leaguePairing : prisma.cupPairing;
      const round = kind === "league" ? prisma.leagueRound : prisma.cupRound;
      await pairing.updateMany({
        where: { id: pairingId },
        data: { updatedAt: new Date() },
      });
      const row = await pairing.findUnique({
        where: { id: pairingId },
        select: { roundId: true },
      });
      // La dernière des écritures de résultat d'une ronde constate sa clôture.
      if (row)
        await round.updateMany({
          where: { id: row.roundId },
          data: { updatedAt: new Date() },
        });
    }
    return apply();
  });
}

export async function runResultMutation(
  apply: () => Promise<unknown>,
  reportError: (error: unknown) => void,
): Promise<void> {
  if (isPrismaTransactionActive(prisma)) await apply();
  else void apply().catch(reportError);
}
