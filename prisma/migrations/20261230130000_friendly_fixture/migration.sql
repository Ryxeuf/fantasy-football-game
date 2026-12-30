CREATE TABLE "FriendlyFixture" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "homeTeamId" TEXT NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "awayTeamId" TEXT REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "invitationHash" TEXT,
 "expiresAt" TIMESTAMP(3) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "FriendlyFixture_invitationHash_key" ON "FriendlyFixture"("invitationHash");
CREATE INDEX "FriendlyFixture_homeTeamId_idx" ON "FriendlyFixture"("homeTeamId");
CREATE INDEX "FriendlyFixture_awayTeamId_idx" ON "FriendlyFixture"("awayTeamId");
ALTER TABLE "LeagueMatchSheet" ADD COLUMN "friendlyId" TEXT REFERENCES "FriendlyFixture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "LeagueMatchSheet_friendlyId_key" ON "LeagueMatchSheet"("friendlyId");
