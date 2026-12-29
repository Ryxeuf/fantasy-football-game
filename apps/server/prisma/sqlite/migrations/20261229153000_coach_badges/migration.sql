CREATE TABLE "Badge" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "icon" TEXT NOT NULL DEFAULT '🏅',
  "color" TEXT NOT NULL DEFAULT '#C89B3C',
  "category" TEXT NOT NULL DEFAULT 'community',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isPublic" BOOLEAN NOT NULL DEFAULT true,
  "archived" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_DATETIME,
  "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "Badge_slug_key" ON "Badge"("slug");
CREATE TABLE "UserBadge" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "badgeId" TEXT NOT NULL,
  "awardedAt" DATETIME NOT NULL DEFAULT CURRENT_DATETIME,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "awardedById" TEXT,
  "reason" TEXT,
  "expiresAt" DATETIME,
  CONSTRAINT "UserBadge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserBadge_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "Badge"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "UserBadge_userId_badgeId_key" ON "UserBadge"("userId", "badgeId");
CREATE INDEX "UserBadge_badgeId_idx" ON "UserBadge"("badgeId");
