ALTER TABLE "LeagueMatchSheet" ADD COLUMN "engineMatchId" TEXT;
ALTER TABLE "LeagueMatchSheet" ADD COLUMN "engineImportedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "LeagueMatchSheet_engineMatchId_key" ON "LeagueMatchSheet"("engineMatchId");
