# CLAUDE.md — Memoire / patterns Nuffle Arena

> Fichier de memoire long-terme pour Claude Code. Documente les
> conventions du repo et les patterns recurrents decouverts au fil
> des sessions. A relire avant de demarrer du travail non-trivial.

## Layout monorepo

```
apps/
  server/       # Express + Prisma (PostgreSQL prod, SQLite tests)
  web/          # Next.js 14 app router
  mobile/       # Expo React Native
packages/
  sim-engine/   # Sim Pro League (TS, pur)
  game-engine/  # Match engine BB en ligne (TS, pur)
  nfl-mapper/   # @bb/nfl-mapper — mapping NFL→BB (race/poste/SPP, pseudonymize, pur)
  shared-types/ # Types partages
  ui/           # @bb/ui — composants UI partages
  config/       # Config partagee (tsconfig, lint…)
prisma/         # Schema + migrations
```

Outils : pnpm workspaces, Turbo pour les tasks, Vitest pour les tests
(server + web), Playwright pour E2E.

> **Module NFL Fantasy** (axe additionnel, pas un remplacement de BB) :
> mode MPG-like sur stats NFL reelles skinnees Blood Bowl. Services
> `apps/server/src/services/nfl-fantasy-*.ts` + `nfl-ingest*.ts`, package
> pur `@bb/nfl-mapper`, ~14 modeles Prisma `Nfl*`, pages
> `apps/web/app/nfl-fantasy/*` + `app/admin/nfl-fantasy/*`. Doc dediee :
> [`docs/nfl-fantasy/README.md`](./docs/nfl-fantasy/README.md).

## Conventions code

### Backend (`apps/server`)
- **Services** : pure logic dans `src/services/*.ts`. Pas d'I/O dans
  les fonctions exportees marquees "pur".
- **Routes** : `src/routes/*.ts` avec handler + Zod schema + middleware
  (`authUser`, `adminOnly`, `validate`).
- **Validation des entrees** : toute route mutante qui lit `req.body`
  DOIT passer par `validate(schema)` (idem `validateQuery` /
  `validateParams`, cf. `middleware/validate.ts`). Le handler NE recaste
  PAS `req.body as { ... }` : il type via le schema
  (`const body: z.infer<typeof schema> = req.body`, ou un
  `export type XInput = z.infer<...>` pose a cote du schema) pour que
  tout drift schema/handler echoue a `tsc`. Garde CI :
  `routes/no-raw-body-cast.test.ts` interdit tout `req.body as` dans
  `routes/` (migration complete, denylist vide — tout nouveau cast brut
  fait echouer le test).
- **Erreurs typees** : prefere `class XxxError extends Error` avec un
  `code` enum string plutot que des chaines. Le handler match sur
  `instanceof` pour mapper le status HTTP.
- **Prisma** : preferer `select` (vs include) pour cap les colonnes
  remontees. Pour les agregats multi-rows, **toujours `groupBy`** au
  lieu de N+1.
- **TestSqlite vs Postgres** : les tests utilisent SQLite (`TEST_SQLITE=1`).
  Les colonnes JSON peuvent etre array natif (PG) ou string serialisee
  (sqlite mirror). Toujours faire un parser tolerant aux deux.

### Frontend (`apps/web`)
- Next.js 14 app router, `"use client"` au top pour les pages
  interactives.
- `apiRequest<T>(path, init?)` dans `app/lib/api-client.ts` pour les
  fetchs. `ApiClientError` pour les status non-2xx.
- i18n via `useLanguage()` (`app/contexts/LanguageContext.tsx`) +
  `app/i18n/translations.ts`. Pour les pages polish jetable, OK de
  hardcoder le francais.
- `data-testid` parlants : `roster-toolbar`, `top-earner-1`,
  `wallet-tx-bet`. Stables vs text selectors.

## Patterns recurrents

### Caps server-side plus stricts que CLI (J)
Un wrapper d'un CLI offline doit avoir des caps Zod plus stricts pour
eviter de saturer l'event loop prod.

```ts
// CLI accepte matches ≤ 1000, subscribers ≤ 5000
// Route admin accepte matches ≤ 50, subscribers ≤ 1000
export const loadtestSchema = z.object({
  matches: z.number().int().min(1).max(50),
  subscribers: z.number().int().min(1).max(1000),
  events: z.number().int().min(1).max(200),
});
```

### Aggregation `groupBy` au lieu de N+1 (I, M)
Pour les agregats par groupe (ex: TV par team), un seul round-trip :

```ts
const tvAggregates = await prisma.proTeamRoster.groupBy({
  by: ["teamId"],
  where: { teamId: { in: teamIds }, status: "active" },
  _sum: { tvCached: true },
});
const tvByTeamId = new Map<string, number>();
for (const a of tvAggregates) {
  tvByTeamId.set(a.teamId, a._sum.tvCached ?? 0);
}
```

### Reuse de logique pure pour mining read-only (L)
Quand un service applique une regle (ex: `attributeSpp` calcule les
SPP per-match), on peut le rappeler en mode read-only sur les replays
existants pour reconstituer un historique sans nouvelle table.

```ts
// `attributeSpp` est pur ⇒ on le rappelle pour chaque replay archive
const { rewards } = attributeSpp({ seed, events, casualties, ... });
const own = rewards.find((r) => r.rosterId === playerId);
```

### Fallback retired/dead via teamId (L)
Pour les services filtrant `status='active'`, prevoir un fallback si
le rosterId vise est desormais retired/dead :

```ts
if (!homeIds.has(playerId) && !awayIds.has(playerId)) {
  if (playerTeamId === match.homeTeamId) homeIds.add(playerId);
  else if (playerTeamId === match.awayTeamId) awayIds.add(playerId);
}
```

### Flag brut + flag computed (K)
Quand l'API expose une valeur computed pour cacher un lag (ex:
`level = max(rawDb, computed)`), il faut **aussi** exposer un flag
brut (`readyToLevelUp`) pour signaliser cote UI l'etat "en attente".

```ts
const rawDbLevel = (r.level as number | null) ?? 1;
const computedLevel = levelForSpp(spp);
const level = Math.max(rawDbLevel, computedLevel);
const readyToLevelUp = computedLevel > rawDbLevel; // flag brut
```

### `Promise.all([detail, optional])` (L)
Charger un endpoint principal + un endpoint optionnel en parallele
dans le meme `useEffect`. Catch sur l'optionnel ⇒ `[]` au lieu de
bloquer l'affichage du detail.

```ts
Promise.all([
  apiRequest<PlayerDetail>(`/api/pro-league/players/${id}`),
  apiRequest<HistoryResponse>(`/api/pro-league/players/${id}/history`)
    .catch(() => ({ matches: [] }) as HistoryResponse),
]).then(([d, h]) => { setData(d); setHistory(h.matches); });
```

### Backwards-compat sur champs API ajoutes (K)
Ajouter un champ optionnel `?` cote UI quand l'API change. Permet de
deployer le frontend avant la prochaine PR serveur.

```ts
interface RosterProgression {
  readonly level: number;
  readonly spp: number;
  /** Lot K — applier en retard. Optionnel pour retro-compat pre-K. */
  readonly readyToLevelUp?: boolean;
  readonly tv: number;
}
```

### Jeu en ligne : personnalisation des maillots

La gestion des maillots dans la fiche d’équipe est une fonctionnalité du jeu en ligne : elle doit toujours partager le flag `online_play` (UI et API), sans flag séparé. Masquer complètement l’éditeur si le coach n’a pas accès au jeu en ligne ; protéger `PATCH /team/:id/jersey` avec `requireFeatureFlag(ONLINE_PLAY_FLAG)`. Les nouvelles races et extensions de personnalisation suivent la même règle. Ne pas bloquer la gestion classique des équipes ni effacer les palettes déjà sauvegardées lorsque le flag est désactivé.

### Kill-switch flag ≠ feature flag (O.B.1)
Quand un flag implemente une logique de **blocage** (validation,
maintenance, rate-limit strict) plutot que d'activation feature, l'env
`FEATURE_FLAGS_FORCE_ENABLED` (utilise en CI) ne doit **pas** le
force-ON. Sinon les E2E qui assument le comportement par defaut
cassent. Le bypass admin doit aussi etre desactive.

```ts
const KILL_SWITCH_FLAGS = new Set<string>([
  REGISTRATION_REQUIRES_VALIDATION_FLAG,
]);

export async function isEnabled(key, userId?, context?) {
  const isKillSwitch = KILL_SWITCH_FLAGS.has(key);
  if (!isKillSwitch && isForceEnabled()) return true;
  if (!isKillSwitch && isAdmin(context)) return true;
  // ... DB lookup normale
}
```

### Provider global avec hook no-op fallback (O.C.3)
Pour un systeme de notifications transversal (toast badge unlock),
monter un `Provider` dans un layout client + exposer un hook qui est
**no-op gracieux** hors provider. Permet de tester les composants
individuellement sans wrapper.

```ts
export function useBadgeNotify(): BadgeToastContextValue {
  const ctx = useContext(BadgeToastContext);
  if (!ctx) {
    return { notifyAndEvaluate: async () => {} }; // no-op
  }
  return ctx;
}
```

### LocalStorage dismiss par couple (entityId, recordId) (O.C.2)
Pour qu'un banner "Dernier X" ne re-affiche pas le meme record apres
dismiss, utiliser une cle composite plutot qu'une cle globale.

```ts
function dismissKey(teamId: string, matchId: string): string {
  return `match_report_dismissed:${teamId}:${matchId}`;
}
```

### Convention Next.js `opengraph-image.tsx` (O.D)
Pour generer une OG image dynamique d'une page App Router, creer
`opengraph-image.tsx` au meme niveau que `page.tsx`. Next.js le
detecte automatiquement et l'expose a `/{route}/opengraph-image`.
Ajouter `generateMetadata` dans un `layout.tsx` voisin si la page est
client-side ("use client").

```
app/pro-league/matches/[id]/
  ├── page.tsx (use client)
  ├── layout.tsx (server, generateMetadata + openGraph + twitter)
  └── opengraph-image.tsx (server, ImageResponse 1200×630)
```

### BB Season 2/3 : apothecary AVANT regeneration (O.A.1)
Bug regressif piegeur : l'ordre regen → apothecary est **inverse** de
la regle BB officielle. Pattern fix :

1. Sur KO/Casualty, set `pendingApothecary` avec
   `fallbackToRegeneration: hasRegen`.
2. Coach decline apothecary → trigger regen en cascade dans
   `applyApothecaryChoice`.
3. Pas d'apothecary disponible → regen directe en fallback path.

### Snapshot lazy compute avec staleness window (Q.A.1+Q.A.2)
Pour un compute couteux (scan replays + attributeSpp), persister un
modele `Snapshot` 1-1 (`@unique playerId`) avec un timestamp
`recomputedAt`. Au read, si `Date.now() - recomputedAt >= STALE_WINDOW_MS`
(ou snapshot inexistant), declenche le recompute synchrone et upsert.
Pas de cron — l'utilisateur "paye" le recompute en ouvrant la page.

```ts
const STALE_WINDOW_MS = 60 * 60 * 1000;
export async function getCareerSnapshot(playerId: string) {
  const existing = await prisma.proPlayerCareerSnapshot.findUnique({
    where: { playerId },
  });
  const isStale = !existing ||
    Date.now() - existing.recomputedAt.getTime() >= STALE_WINDOW_MS;
  if (isStale) return recomputeCareerSnapshot(playerId);
  return mapToView(existing);
}
```

### Hook post-settlement encapsule (Q.D.1, Q.D.2, Q.B.3)
Quand `settleMarketsForMatch` doit aussi settle d'autres entites
(picks, survivor entries, fan predictions), chaque call est dans un
`try/catch` isole pour ne pas faire echouer le bet settlement principal :

```ts
try {
  await settlePicksForMatch({ matchId, result: match.outcome as PickSelection });
} catch (e) {
  serverLog.error(`[pro-prediction-leagues] settle failed for match ${matchId}`, e);
}
```

Le service externe doit etre idempotent (skip si deja settled).

### Blocklist regex auto-flag pour user-generated text (Q.B.2)
Pour moderer les inputs texte sans Perspective API, un array de regex
case-insensitive verifie a la creation. Si match, `flaggedAt` +
`flagReason='blocklist:<pattern>'` set automatiquement. `listComments`
filtre alors selon perspective (auteur+admin voient flagged, autres non).

```ts
const BLOCKLIST_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: "slur-1", regex: /\bn[\W_]*i[\W_]*g[\W_]*g[\W_]*(?:e[\W_]*r|a)\b/i },
];
export function detectBlocklist(body: string): string | null {
  for (const { name, regex } of BLOCKLIST_PATTERNS) {
    if (regex.test(body)) return name;
  }
  return null;
}
```

### Heuristique scoring pure pour user-generated text (Q.B.3)
Pour scorer une prediction texte fan vs resultat reel : regex parsing
du score "X-Y" + substring case-insensitive du slug/nom equipe.
Accepte les 2 ordres (home-away ET away-home). `"perfect"` si team +
score, `"winner"` si team seul, `"wrong"` sinon. 100% pur, testable
en unit sans Prisma.

### Window post-action avec auto-close cote service (Q.B.1)
Pour les actions valides N heures apres un event (vote MVP 24h),
check `Date.now() - completedAt.getTime() > WINDOW_MS` au submit.
Cote UI, calculer `windowClosesAt` et disable les boutons. Pas
besoin de cron pour close si on accepte "silent close" — l'API
rejette, l'UI affiche fermee.

### Settle progressif multi-match round (Q.D.2)
Pour le Survivor : chaque entry reference un round (pas un match
specifique). Au fil des matches completed d'un round, on appelle
`settleSurvivorRound(roundId)` qui :
1. Charge entries pending du round
2. Pour chaque entry, cherche le match ou la team piquee a joue
3. Si `match.outcome` existe → settle (alive/eliminated)
4. Sinon → skip, l'entry reste pending pour le prochain call

Evite un trigger explicite "round completed", marche par accumulation.

### Séquence de fin de match BB : l'ORDRE des étapes est une règle

Livre p.68 : 1/ consigner résultats et gains — 2/ fans dévoués —
3/ **AMÉLIORATION DE JOUEURS** — 4/ **EMBAUCHES puis RENVOIS** —
5/ erreurs coûteuses. Ce n'est pas cosmétique :

- une compétence gagnée à l'étape 3 **change le prix de recrutement** d'un
  journalier (et la VE de l'équipe au moment des achats) ;
- les embauches précèdent les renvois : s'il n'y a pas la place pour un
  positionnel, il faut attendre le match suivant ;
- un joueur **mort** est retiré AVANT toute autre action d'après-match : sa
  place (et son numéro) sont libres pour un recrutement.

`recordOfflineLeagueResult` joue l'étape 3 via un hook injecté
(`applyAdvancements`) plutôt qu'après coup — c'est le seul point où la
feuille de match peut s'insérer au bon endroit de la séquence.

```ts
const outcome = await recordOfflineLeagueResult({
  ...offlineInput,
  applyAdvancements, // joué entre PSP/blessures et achats
});
```

Piège associé : compter les joueurs « vivants » en JS (`!p.dead`) sans
filtrer `firedAt` laisse un licencié occuper un des 16 emplacements. Le
filtre canonique `ACTIVE_PLAYER_WHERE` s'applique aussi aux caps de roster.

### Joueurs SYNTHÉTIQUES de feuille de match (journaliers, Star Players)

Deux familles de joueurs jouent le match sans exister au roster :
journaliers (`journeyman-<side>-<n>`) et Star Players engagés en coup de
pouce (`star-<side>-<slug>`). Ils sont **dérivés** à la lecture de la
feuille (jamais persistés), acceptés par `LeagueMatchEvent` (pas de FK sur
`actorPlayerId`/`targetPlayerId`) et exclus de toute persistance post-match
via `isSyntheticSheetPlayerId` — SPP, blessures, SPP bonus, licenciements.

Corollaire : tout nouveau flux « roster réel » doit filtrer par cette
fonction, et tout nouveau picker d'évènement doit les PROPOSER (sinon on ne
peut pas leur attribuer un TD ou le titre de Joueur du Match).

Un journalier peut être **recruté** en fin de match (`kind: "journeyman"`) :
il perd Solitaire, garde ses PSP et l'évolution de l'étape 3. La saisie ne
porte que l'id du journalier — le serveur redérive prix, poste, PSP
officiels et évolution (`enrichJourneymanPurchases` + `buildJourneymanHire`).

Le poste se choisit **par journalier**, pas par équipe. La colonne
`journeymenHome/Away` porte les deux formes — `{ position }` (choix global,
historique) et `{ positions: [slug | null] }` (rang → poste) — et le PATCH
d'avant-match les FUSIONNE : écrire l'une sans l'autre effacerait le choix
déjà posé. Un rang absent/inconnu retombe sur le choix global puis sur le
Trois-quart de base, ce qui rend une feuille antérieure lisible sans backfill
et préserve les choix quand le contingent grossit. Les quatre dérivations de
la feuille passent par `journeymenChoiceInput`, sinon elles divergent.

Éligibilité (livre p.94, confirmé le 2026-11-09) : un journalier ne se
prend que sur un poste dont les Mots-clés déclarent « Trois-quart » (base
d'abord, repli `KEYWORDS_SEASON3`) **et** de quantité 0-16. Un Trois-quart
à quota réduit (Orques : Trois-quart Gobelin 0-4 ; Alliance du Vieux
Monde : Aspirant Halfling, Trois-Quart Nain 0-3) n'en fournit PAS — la
version précédente l'ouvrait à tort. Repli pour un roster sans mots-clés
(Saison 2, données anciennes) : le ou les postes de plus grand `max` s'il
atteint 12 — un test en table vérifie que chaque roster S2/S3 du moteur
garde au moins un poste. Tri `max` décroissant puis coût : le 0-16 est le
DÉFAUT. Un choix STOCKÉ devenu inéligible retombe sur le défaut, sauf si le
gel de la feuille a baké CE poste à CE rang (`bakedPositionNames`) : une
feuille figée (validée comprise) ne bouge pas, et le picker l'affiche
encore (`withFrozenLegacyOptions`). Le mort relevé n'est PAS concerné : sa
règle (« un Trois-quart de la fiche ») garde l'ancienne sélection, 0-12+ OU
Mot-clé, via `troisQuartPositionsForRoster` — ne pas re-coupler les deux.

Trois pièges rencontrés en corrigeant les journaliers (sept. 2026) :

- **Appartenance** : tout contrôle « ce joueur est-il de ce côté ? » doit
  ajouter les journaliers dérivés (`deriveSideJourneymen`) aux
  `team.players`, sinon l'API refuse une évolution que la feuille propose
  (« Joueur journeyman-away-1 hors de l'équipe extérieur »). Même règle pour
  `computeSheetSpp` : le côté d'un id synthétique se lit dans l'id
  (`syntheticSheetPlayerSide`) — un JDM journalier sans stat-line n'avait
  sinon aucun PSP.
- **Gel = re-gel** : le snapshot bake les journaliers ET leur valeur dans la
  VEA figée. Toute mutation d'avant-match qui change un journalier (poste)
  doit re-baker le côté (`rebakeFrozenJourneymen`), sinon la VEA/cagnotte et
  le roster « version du match » divergent des pickers. La valeur du
  contingent est stockée à part (`journeymenValue`) ; à défaut, on relit le
  poste BAKÉ dans le libellé « Journalier (<poste>) » de chaque entrée — le
  choix STOCKÉ peut en diverger sur une feuille dont le poste a changé avant
  que le re-gel existe (pas de backfill possible).
- **Tirage « Hasard » sans TeamPlayer** : l'endpoint d'équipe ne sert pas les
  journaliers ; la feuille tire (`rollJourneymanRandomPrimary`) avec un seed
  feuille + journalier + POSTE + catégorie, et la validation re-dérive les
  candidats (`verifyJourneymanAdvancement`). Un journalier n'ayant pas
  d'`applyAdvancementChoice`, ce module porte TOUS ses contrôles — y compris
  la caractéristique (cohérence D8 / caractéristique, bornes BB2025), que le
  schéma Zod ne valide qu'en forme — et la trace
  (`applied`/`skipReason`) est fusionnée avec celle du roster dans l'ordre de
  la saisie — auparavant, les entrées de journaliers étaient PERDUES à la
  validation (liste réécrite = roster seul).

- **Prix recalculé ⇒ débit recalculé** : `enrichJourneymanPurchases` fixe le
  prix d'un journalier recruté (poste + évolution + surcoût Élite), mais
  `treasuryDebit*` était sommé AVANT, sur les montants saisis — un coach qui
  laissait 0 obtenait un joueur à 60 000 po de valeur pour 0 po débité. Tout
  enrichissement serveur d'un achat doit répercuter son écart sur le débit
  (`purchasesGoldDelta`). La chaîne complète (poste → PSP → tirage →
  évolution → recrutement → trésorerie) est rejouée sur une vraie base par
  `tests/e2e-api/specs/leagues-sheet-journeymen-orc.spec.ts` ; les fixtures
  `/__test/seed-rosters` portent pour cela le roster orque et la table
  Agilité ENTIÈRE (`resolveRandomPrimaryPool` ne garde que les slugs présents
  en base dès qu'il en trouve un — un catalogue partiel n'a rien à tirer).

- **Un garde-fou de reversion compare à l'état À LA CRÉATION, jamais à zéro**
  (retour testeur, 2026-09-19) : un journalier ou un mort relevé recruté est
  créé AVEC 1 match joué, ses PSP et son évolution du match
  (`applyOfflinePurchasesForTeam`), et `offlinePurchasesConsumed` lisait ces
  compteurs comme un usage POSTÉRIEUR — « Reversion impossible:
  purchase-consumed », feuille définitive. La référence vit dans la trace
  (`createdPlayers`) pour les feuilles récentes et se REDÉRIVE des achats du
  snapshot pour les anciennes (`league-offline-purchase-baseline`, pur ;
  alignement dans l'ordre des achats créateurs, vérifié poste + nom, zéro si
  un achat a été sauté). Tout nouveau compteur posé à la création d'un joueur
  de feuille recruté doit entrer dans cette référence.

Piège voisin (A159) : une règle d'affichage posée côté web (« seule la Ligue
retenue ») ne couvre que la page qui l'importe — le même roster, consulté
depuis la section Ligue, passait par `GET /leagues/:id/teams/:teamId/roster`
qui servait toutes les Ligues du roster. `displayedRegionalLeagues` existe
désormais aussi côté serveur (`services/roster-regional-rules`).

### Maîtres de la Non-vie : le mort relevé, TROISIÈME famille synthétique

« Relever le Mort » (une fois par match, adversaire tué de Force ≤ 4 sans
Minus ⇒ un Trois-quart de la fiche en réserve, embauche GRATUITE en fin de
match tant que la liste < 16) est portée par `services/league-sheet-raised-dead`
(pur) et suit le patron des journaliers, id `raised-<side>-1` :

- **Le choix est stocké, le joueur est dérivé.** `raisedDeadHome/Away` porte
  `{ victimId, position }` ; le Trois-quart n'existe que tant que la sortie du
  mort est consignée dans les évènements (`raiseDeadSideView`, UNE dérivation
  pour affichage, choix, appartenance d'évolution, tirage et recrutement).
  `null` = pas relevé — Prisma 6 accepte `null` en écriture sur une `Json?`
  (vérifié sur le client SQLite), pas besoin de `Prisma.DbNull`.
- **Minus = `stunty`**, pas `titchy` (Microbe). La description anglaise du
  catalogue disait « Titchy » à tort.
- **Gratuit ≠ sans valeur** : achat `raised_dead`, coût forcé à 0 côté
  serveur (`purchasesGoldDelta` corrige le débit d'un montant saisi), valeur
  pleine en VE par la matérialisation habituelle (`applyOfflinePurchasesForTeam`
  traite `raised_dead` comme `journeyman` : PSP, évolution, `matchesPlayed`).
  Relevé absent / doublé / tué à son tour / liste à 16 ⇒ « dépense diverse »
  à 0 et évolution tracée « non recruté ».
- **Tout nouveau chemin « joueur de feuille » doit le connaître** : pickers,
  `computeSheetSpp` (côté dans l'id), `assertOwnership`,
  `rollJourneymanRandomPrimary`, `reviewJourneymanAdvancements`
  (`isSheetOnlyAdvancingPlayerId`), Mots-clés de Haine, noms d'actions de
  coupe. La chaîne complète est rejouée par
  `tests/e2e-api/specs/leagues-sheet-raise-dead-undead.spec.ts` (fixture
  roster `undead` avec `specialRules` EN BASE — la règle se lit base d'abord).
- Piège corrigé au passage : `parsePurchases` côté web ramenait tout type
  inconnu à « Joueur » et perdait `journeymanId` — un recrutement de
  journalier relu après rechargement redevenait un achat de joueur sans poste.
  Extrait en module pur (`sheet/purchases.ts`), il conserve chaque type.

**Contagieux (Nurgle) est la SECONDE SOURCE du même joueur**, pas une
quatrième famille. `RaiseSource = masters_of_undeath | plague_ridden` : la
source n'est PAS stockée, elle se redérive de l'éligibilité de la victime
(la gratuite l'emporte si les deux s'appliquent — Morts-Vivants avec Guffle
Pussmaw). Ce qui diffère, et rien d'autre :

- **Déclencheur** : un résultat Mort sur un BLOCAGE (`InjuredPlayer.cause` =
  `casualty` / `block` / `blitz`) dont `causedByPlayerId` est un joueur du
  côté porteur du Trait — `eligibleRaiseVictims` reçoit donc `own` en plus
  de `opponents`, et `sideSheetPlayers` sert les deux côtés. Une agression
  mortelle ne contamine pas.
- **Exclusions** : ni Gros Bras, ni Décomposition (`decay`), ni Régénération,
  ni Minus — pas de plafond de Force. Gros Bras est un MOT-CLÉ de poste
  (`Position.keywords` base d'abord, `KEYWORDS_SEASON3`, table des Star
  Players) ; l'heuristique Solitaire du moteur ne sert que sans mots-clés,
  jamais pour un Star Player (Solitaire sans être Gros Bras).
- **Deux slugs pour un Trait** : `contagieux` (roster Nurgle Saison 3) et
  `plague-ridden` (catalogue antérieur, Star Players) — `hasPlagueRiddenTrait`
  connaît les deux.
- **Prix** : « de la même manière que les Joueurs Journaliers » = AU PRIX du
  poste plus le surcoût d'évolution (`hireCost`), jamais gratuit ; le montant
  saisi est ignoré dans les deux sens (`purchasesGoldDelta`).
- **Barème du CÔTÉ** : Nurgle porte Bagarreurs Brutaux, donc en Ligue un TD
  du Contaminé vaut 2 PSP et une sortie 3 — piège rencontré en écrivant la
  spec e2e (`leagues-sheet-contagious-nurgle.spec.ts`, fixture roster
  `nurgle` sans Maîtres de la Non-vie).

### Gel « version du match » : tout, dès l'OUVERTURE de la feuille

Un gel partiel (en-tête seul) ou tardif (1re soumission) laisse une fenêtre
pendant laquelle les valeurs live bougent — bug observé : TV et cagnotte
différentes entre le brouillon et la feuille validée. `captureMatchSnapshots`
fige l'ÉTAT COMPLET (joueurs, staff, VE/VEA, trésorerie, fans, journaliers)
à `createMatchSheet`, et rattrape les feuilles antérieures **à la lecture**
en PRÉSERVANT les valeurs déjà figées (`parseFrozenTeamValues`).

Corollaire (retour testeur, 2026-10-29) : un gel à l'ouverture ne vaut que
s'il part d'un état À JOUR. Une J+1 ouverte avant la validation de la J
restait « comme si les équipes n'avaient pas joué ». Deux gardes, sans
colonne nouvelle :

- **à l'ouverture** (`league-sheet-open-guard`, pur) : refus 409
  `previous_match_pending` tant qu'une rencontre d'une journée ANTÉRIEURE de
  la saison, impliquant une des deux équipes, n'est pas close ; le
  commissaire force (`force: true`) une journée reportée, jamais un coach ;
- **après** (`league-sheet-snapshot-freshness`, pur) : chaque gel porte déjà
  son `capturedAt` — une autre feuille de l'équipe validée ou invalidée
  APRÈS le rend périmé (`snapshotFreshness`). `POST …/sheet/refresh` refait
  le gel sans rien préserver, en brouillon seulement, et refuse si la saisie
  cite un joueur que le nouveau gel ne connaît plus.

Piège de test : une spec e2e qui joue la journée 2 d'une équipe avant la
journée 1 de son adversaire doit désormais OUVRIR la feuille en commissaire
forcé. Un refus porteur de données sert `{ code, details }` dans l'enveloppe
d'erreur ; le client web les propage (`ApiClientError.details`).

### `computedSpp` doit couvrir les joueurs SANS stat-line

Le summarizer ne produit une stat-line que pour les joueurs ayant un
évènement. Un **Joueur du Match** sans TD/sortie/passe n'en a donc pas, et
son palier d'évolution n'était pas proposé avant la validation — alors que
la validation lui créditait bien ses PSP. Toute dérivation de PSP doit
ajouter explicitement les JDM (`computeSheetSpp`, partagé entre la lecture
et la validation pour que les deux ne divergent jamais).

### Contenu généré automatiquement ⇒ publication explicite

Le bracket de playoffs est généré par un hook à la clôture de la phase
régulière : les coachs découvraient un bracket provisoire avant que le
commissaire ait corrigé les seeds. Pattern : un flag de publication + un
endpoint de bascule commissaire, et **les deux** lectures concernées gatées
(le bracket ET les rounds `kind=playoff` du calendrier).

Piège de rétro-compat : `prisma/migrations/` est **gitignoré** ici, le
schéma est appliqué en prod par `prisma db push` (cf. `scripts/db-migrate.sh`)
— donc **aucun backfill de migration n'est possible**. Un flag booléen
simple masquerait d'un coup tous les brackets déjà consultés par les
ligues. D'où le **booléen NULLABLE à trois états** :

```prisma
/// null = saison antérieure (VISIBLE), false = généré non publié, true = publié
playoffsPublished Boolean?
```

`db push` pose `null` sur l'existant (donc visible), et c'est
`startPlayoffs` qui écrit le `false` explicite sur les brackets neufs.
Règle générale : toute colonne de gating ajoutée à ce repo doit être
lisible **sans** backfill.

Pour un endpoint public dont la réponse dépend du rôle, utiliser
`optionalAuthUser` (renseigne `req.user` si un token valide est présent,
ne rejette jamais) plutôt que de dupliquer la route.

### Journal d'équipe : chaque étape stocke son RÉSULTAT

`AuditLog` ne trace que l'admin, `appendAudit` (commissaire) est indexé par
admin et par action, `TeamPlayerStatusEvent` ne couvre que morts/licenciements
— et AUCUN ne stocke l'état obtenu. D'où des écarts de trésorerie et de VE
irreconstituables. `TeamAuditEvent` (modèle append-only, jamais d'UPDATE ni de
DELETE) répond aux trois questions : **qui** (`actorUserId` + `actorRole` +
`actorLabel` figé + `impersonatorId`), **quoi** (`action` dot-case, `details`,
`changes`), **quel résultat** (`after` + colonnes dénormalisées `treasury` /
`teamValue` / `currentValue` + deltas).

Le point clé : **une opération = plusieurs étapes**. Un achat de joueur débite
la trésorerie PUIS `updateTeamValues` réécrit la VE. `correlationId`
(= requestId HTTP) les regroupe, `step` les ordonne, et chacune porte son état
résultant — sinon un chiffre faux est indiscernable d'un chiffre juste calculé
sur un état intermédiaire faux.

```ts
// Capturer AVANT, publier APRÈS le commit : une lecture depuis le client
// global À L'INTÉRIEUR d'une transaction interactive ne verrait pas les
// écritures non committées. Envelopper `$transaction`, jamais son intérieur.
const before = await captureTeamState(auditDb, teamId);
await prisma.$transaction(ops);
await safeRecordTeamAudit(auditDb, { teamId, action: "team.roster.save", before });
```

Toujours `safeRecordTeamAudit` / `withTeamAudit` dans le code métier : l'échec
du journal ne doit jamais faire échouer une mutation déjà committée (même
posture que `safeRecordAdminActionFromRequest`). `recordTeamAudit`, qui lève,
est réservé aux tests. `withTeamAudit` écrit en plus une étape `<action>.failed`
avant de propager, puis relance : une mutation qui a planté au milieu est
justement le cas qu'on cherche à reconstituer.

Garde CI `services/team-audit-coverage.test.ts` (ratchet) : tout module de
`services/`/`routes/` qui écrit sur `Team`/`TeamPlayer`/`TeamStarPlayer` sans
journaliser fait échouer les tests, sauf exemption justifiée. Un journal ne
vaut que s'il est exhaustif. Piège associé : le capture d'audit ne doit pas
s'intercaler devant les lectures métier (des tests assertent l'ordre des
appels Prisma — cf. `league-offline-purchases`). Doc :
[`docs/team-audit-journal.md`](./docs/team-audit-journal.md).

### Contexte ambiant AsyncLocalStorage pour l'identité de l'appelant

Threader `{ userId, ip, requestId }` sur les signatures aurait touché des
dizaines de fonctions sans rapport avec l'audit (route → service → service pur
→ prisma), et n'aurait rien donné pour les jobs. `utils/audit-context.ts` pose
un `AsyncLocalStorage` via `middleware/auditContext.ts`, monté juste APRÈS
`requestContext()` (dont il réutilise le requestId comme corrélation) et
AVANT les routes. L'auth étant par route, `authUser`/`optionalAuthUser`
complètent l'acteur a posteriori (`setAuditActor`) — le store est donc mutable
sur l'acteur et le compteur d'étape, immutable sur le reste.

Hors contexte (script, test unitaire), tout dégrade sans lever : `step` = 1,
corrélation neuve. Pour un job, ouvrir le contexte explicitement :
`runAsAuditJob("league.postmatch.sequence", () => settle(matchId))`.

### Clés API d'administration : un client automatisé agit AU NOM d'un admin

`ApiKey` (change OpenSpec `admin-api-keys`, doc
[`docs/admin-api-keys.md`](./docs/admin-api-keys.md)) : un agent Claude Code,
un script de recette ou une CI s'authentifie par `Authorization: Bearer nak_…`
(ou `X-API-Key`), secret stocké dans SES variables d'environnement
(`NUFFLE_API_URL` / `NUFFLE_API_KEY`), jamais collé dans une conversation.
`pnpm smoke:remote` joue un smoke test en lecture seule contre le serveur
visé. Quatre règles qui ne se voient pas dans un seul fichier :

- **Aiguillage AVANT `jwt.verify`, par le préfixe** (`nak_` ; un JWT commence
  par `eyJ`). Le chemin JWT reste SYNCHRONE (les tests appellent `authUser`
  sans `await`) ; seul le chemin clé est asynchrone. Tout NOUVEAU parseur
  d'`Authorization` passe par `resolveRequestApiKey`
  (`middleware/apiKeyAuth`, mémorisée par requête) — il y en avait quatre
  (`authUser`, `optionalAuthUser`, `requireFeatureFlag`, une copie locale
  dans `routes/feature-flags`, supprimée).
- **Une clé ne porte AUCUN rôle** : ceux du propriétaire sont relus en base à
  chaque requête (`roles ?? role`, comme la connexion et `adminOnly`), et le
  propriétaire doit être admin, valide, ni banni ni supprimé. Refus = 401
  indistinct (`api_key_invalid`).
- **`sessionOnly` pour tout ce par quoi une clé fuitée se perpétuerait** :
  gérer les clés, impersonner (le JWT émis survit à la révocation), changer
  un rôle (compte jetable promu admin), réinitialiser un mot de passe (rendu
  en clair), changer la validité d'un compte, modifier le profil / le mot de
  passe / désactiver le compte courant. Toute nouvelle route qui ÉMET un
  accès (token, mot de passe, rôle, invitation d'admin…) le pose. Il refuse
  aussi une IMPERSONATION : une clé créée en impersonnant un admin lui serait
  attribuée et survivrait au TTL d'1 h.
- **Portée `read` = méthodes sûres, y compris sous `optionalAuthUser`** : un
  POST avec une clé en lecture seule est un 403, jamais une écriture faite en
  anonyme.

Traçabilité : `apiKeyId` voyage dans le contexte d'audit (`setAuditActor`) et
finit dans `AuditLog.apiKeyId` / `TeamAuditEvent.apiKeyId` (nullable : `null`
= session, donc tout l'historique). Le dernier usage s'écrit au plus une fois
par minute, sans `await`. Le `fetch` natif de Node 22 ne suit le proxy des
environnements cloud qu'avec `NODE_USE_ENV_PROXY=1` (posé par `smoke:remote`).

### Soft delete trace + reversion VERIFIEE (morts/licenciements)
Un statut qui retire une entite du perimetre actif (mort, licenciement)
n'est jamais un DELETE : c'est un flag + la **provenance** de qui l'a
pose. La provenance sert a verifier la reversion quand la source est
annulee (invalidation de feuille, annulation de match).

`services/player-status.ts` : `ACTIVE_PLAYER_WHERE` (le filtre canonique
`{ dead: false, firedAt: null }`), `applyPlayerStatus(es)` (idempotent :
skip si deja inactif) et `revertPlayerStatus` qui **refuse** si le statut
courant vient d'une autre source (`status-superseded`). Journal
append-only `TeamPlayerStatusEvent` (au plus 1 event `revertedAt: null`
par joueur).

```ts
const active = await prisma.teamPlayerStatusEvent.findFirst({
  where: { playerId, revertedAt: null }, orderBy: { createdAt: "desc" },
});
if (active.sourceType !== source || active.sourceId !== sourceId) {
  return { skipped: true, reason: "status-superseded" }; // pas de resurrection
}
// puis update CONDITIONNEL : count !== 1 => race => refus
```

Piege associe : filtrer `dead: false` SANS `firedAt: null` (ou l'inverse)
laisse passer la moitie des joueurs sortis. Garde CI :
`services/player-status-filters.test.ts` (ratchet + exceptions justifiees).

### La clôture d'une saison est un acte du commissaire, jamais un effet de résultat

Le dernier résultat validé fermait la saison de lui-même (`status =
completed`), et l'erreur de saisie sur ce dernier match devenait définitive
(« Reversion impossible: season-completed »). Règle : un résultat complète
la JOURNÉE (et démarre les playoffs), jamais la saison. `closeSeason`
(`POST /leagues/seasons/:id/close`) est le seul chemin de clôture — c'est lui
qui persiste le palmarès et déclenche la clôture thématique, et le panneau
admin invite à cliquer quand tout est joué. Une journée ré-ouverte par une
invalidation repasse `in_progress` (jamais un statut hors
`pending | in_progress | completed`, que l'UI afficherait en brut).

### Rondes suisses de coupe : la FK vit sur le match, le classement reste dérivé

`CupRound` / `CupPairing` (`docs/cup-swiss-rounds.md`) : le match local
matérialise la rencontre par `LocalMatch.cupPairingId` (**unique**, comme
`Match.leaguePairingId`) — c'est l'unicité qui empêche deux coachs de créer
deux matchs pour la même rencontre (P2002 → 409), pas un verrou applicatif.
Les exempts (`bye`) ne sont pas des points persistés : `cupByesByTeamId` les
injecte dans `computeCupStandings` à la lecture. Le moteur `swiss-pairing`
est pur (classement + historique → rencontres) : le service lui PASSE le
classement, il ne le recalcule jamais.

Piège de test associé : la suite `tests/e2e-api` réutilise un serveur déjà
présent sur le port 18002 (`isServerUp`). Un serveur resté vivant d'un run
précédent (ou lancé pour des captures) fait échouer TOUTE la suite en
`ECONNREFUSED` quand il meurt en cours de route — tuer `src/index.ts` avant
de relancer.

### Une colonne de RATTACHEMENT nullable ne peut pas servir de garde-fou

`Match.leagueRoundId` est `String?` avec `onDelete: SetNull`, et
`prisma/migrations/` est gitignoré (prod = `db push`) : elle est NULL sur les
matchs antérieurs à la colonne comme sur ceux dont le round a été supprimé.
Le garde-fou d'invalidation s'en servait pour reconnaître un match de
play-off — d'où « Reversion impossible: playoffs-generated » sur un match de
play-off bien réel. La source fiable est le lien OBLIGATOIRE :
`LeaguePairing.roundId`. Règle : un garde-fou lit la colonne non nullable du
chemin (ici le pairing), la nullable ne servant que de repli.

Corollaire de la même famille : `LeagueRound.kind` a pour défaut `"regular"`,
donc un tour de bracket créé à la main par le commissaire ne se déclare PAS
play-off. `bracketSlot` suffit à le reconnaître.

Piège voisin dans le même service : `advancePlayoffsAfterPairingComplete`
numérotait le tour suivant `round.roundNumber + 1`, or `startPlayoffs` crée
UN round par slot (demi 1 = N, demi 2 = N+1) — la finale visait donc le
numéro du round frère et la contrainte unique `(seasonId, roundNumber)`
faisait échouer sa création en silence. Tout nouveau round de saison doit
s'allouer `max(roundNumber) + 1`.

### Les Prières à Nuffle qui changent le barème de PSP

Trois prières de la table D16 modifient les PSP et sont dérivables de la
feuille : 10 « Passe Parfaite » (Réussite à 2 PSP), 11 « Réception
Étourdissante » (1 PSP au réceptionneur) et 13 « Frénésie d'Agression » (une
Élimination sur Agression rapporte les PSP d'Élimination). Le réceptionneur
d'une passe est saisi dans `targetPlayerId` et compté
(`PlayerStatLine.receptions`), mais ne gagne RIEN par défaut : la Réussite
revient au lanceur.

`league-sheet-prayer-spp` (pur) alimente les deux chemins, qui ne peuvent
donc pas diverger : `computeSheetSpp` (PSP affichés, et prix de recrutement
d'un journalier) et `buildOfflineInputFromSummary` (PSP persistés, via le
canal `sppBonus` déjà couvert par la reversion). Chaque côté n'applique que
SES prières. La reconnaissance se fait sur le JET, `prayerId` étant absent
des feuilles anciennes.

Les prières 10 et 11 sont des bonus ADDITIFS (appliqués après le barème).
La 13 ne l'est pas : elle change la QUALIFICATION de l'agression, qui devient
une sortie — elle est donc servie au summarizer par côté
(`foulingFrenzySides` → `MatchSummaryOptions.foulingFrenzy`), cf. le patron
suivant. La 12 « Interaction avec les Fans » n'est PAS câblée : la feuille
ne saisit pas l'auteur d'une sortie par le public.

### Une « sortie » est une élimination qui RAPPORTE DES PSP

Bug observé (sept. 2026) : la feuille annonçait 5 sorties pour 4 blocages +
1 agression. Le summarizer comptait toute élimination blessante comme sortie
— l'agression créditait 2 PSP à son auteur, le compteur d'équipe (colonnes
Sor+/Sor-, bonus « sorties infligées ») additionnait aussi public, Actions
Spéciales et atterrissages — et le classement des cogneurs réécrivait une
troisième règle. Règle du livre : seule une Élimination sur Blocage rapporte
des PSP, sauf exception nommée.

`eliminationEarnsSpp(event, options)` (`league-match-summary`, pur) est LA
définition. Blocage : toujours. `special_elim` : « Innovateur Violent ».
`ttm_landing` : « Vol Fatal ». `aggression` : Prière 13 du côté. Public,
esquive ratée, temporisation : jamais. Compteur d'équipe ET stat-line en
dérivent (invariant testé : sorties d'équipe = Σ sorties créditées). Une
agression reste une agression (colonne Agr) et sa blessure est consignée.

Les exceptions sont des OPTIONS (compétences du COUP D'ENVOI relues dans le
gel, prières de la feuille), construites en UN endroit :
`league-sheet-summary-options.buildSheetSummaryOptions` (pur). Trois
consommateurs, qui ne peuvent pas diverger : la feuille
(`sheetSummaryOptions`, lecture ET validation), les classements individuels
de saison (`league-player-stats`, feuille par feuille) et la
resynchronisation d'une feuille validée. Tout nouveau lecteur de sorties en
part — ne JAMAIS re-tester `kind === "casualty"` ailleurs.

```ts
const summary = summarizeMatchSheet(
  events,
  sheetSummaryOptions(teams, sheet), // gel + prières
);
// classement de saison : la même chose, évènement par évènement
if (eliminationEarnsSpp(toSummaryEvent(e), optionsBySheetId.get(e.matchSheetId) ?? {})) …
```

Reprise du passé : `prisma/migrations/` est gitignoré, donc pas de backfill.
`league-sheet-casualty-resync` rejoue les seuls DELTAS qui dépendent des
sorties (participants, `totalCasualties` + PSP au barème du côté, bonus du
pairing avec bonus commissaire conservé, snapshot `offlineResultInput`
réécrit pour que l'invalidation reprenne le bon montant), idempotent et
journalisé. Script `db:resync-sheet-casualties` (simulation par défaut,
`-- --apply`). Même posture que `db:repair-build-psp`.

**Élimination ≠ blessure** (2026-10-29, règle v2) : une élimination soignée
par l'Apothicaire ou la Régénération reste une sortie et rapporte ses PSP
(« même si l'élimination est ensuite annulée »). `eliminationOccurred` dit
qu'il y a eu élimination (Blocage / Action Spéciale : par le TYPE, gravité ou
non ; les autres : gravité ou issue `healed` « Aucune séquelle ») ;
`isInjurySeverity` ne sert qu'à ce qui se PERSISTE (absence, séquelle, mort,
Haine, relevé). `healed` vit dans la colonne de gravité et n'entre jamais
dans `summary.injuries`. Même passe : le « Lancer Sécurisé » (`team_throw`,
1 PSP au LANCEUR, `safeThrows`) s'ajoute à l'atterrissage (1 PSP au lancé) —
il n'était pas câblé. Les deux sont rattrapés par `CASUALTY_RULE_VERSION = 2`.

Compteur limitrophe à NE PAS aligner : le « sac de frappe » compte les
éliminations SUBIES, volontairement plus large (un joueur sorti par une
agression ou par le public l'est bel et bien). Il lui manquait en revanche la
condition de base — une blessure effectivement consignée
(`isInjurySeverity`) : une agression sans effet classait sa cible. Depuis la
règle v2, il lit `eliminationOccurred` : une élimination soignée y compte.

### Un correctif de CALCUL ne corrige pas un compteur PERSISTÉ

Suite directe, et la vraie raison pour laquelle le bug des « 5 sorties » est
resté visible après son correctif : la ligue PERSISTE ses compteurs à la
validation (Sor+/Sor-, points bonus du pairing, `totalCasualties`, PSP). La
feuille, elle, se RELIT avec la règle courante. Les deux ont donc divergé sur
tout ce qui était déjà validé, et le rattrapage n'était branché que sur un
script d'opérateur — qui n'a jamais tourné en prod.

Règle : un changement de règle qui touche une valeur persistée se livre avec
son DÉCLENCHEUR, pas seulement avec son correctif. Patron retenu, celui des
recomputes paresseux du repo (pas de cron, le lecteur paie) mais à fenêtre
VERSIONNÉE plutôt que temporelle — la règle ne change qu'une fois :

```prisma
/// null = feuille validée avant la règle (à rattraper).
casualtyRuleVersion Int?
```

`CASUALTY_RULE_VERSION` vit dans `league-match-summary`, à côté de la règle
elle-même. La validation l'écrit ; `healSeasonCasualties` (appelé par
`computeSeasonStandings`, seul entonnoir des classements) balaie les feuilles
périmées de la saison, les rattrape et les marque. Trois précautions :

- **marquer aussi les refus DÉFINITIFS** (saison clôturée, snapshot absent,
  rencontre de coupe), sinon ils sont retentés à chaque consultation sans
  jamais bouger — mais PAS `sheet-not-validated`, qu'une revalidation résout ;
- **best-effort de bout en bout**, y compris un `try/catch` au point d'appel :
  la garantie « un classement se sert toujours » vit là, pas dans la
  discipline de l'appelé ;
- après le passage, la lecture ne coûte qu'une requête sans résultat.

### L'ordre de tri d'un classement se lit dans les colonnes AFFICHÉES

Le classement de ligue montre `Pts | Bo | MJ | For | TD+ | TD- | Diff TD |
Sor+ | Sor- | Diff Sor` mais n'en triait que trois : les points bonus (`Bo`,
comptés À PART de `points` — c'est leur seule matérialisation) et les
forfaits (`For`) n'entraient jamais dans le départage. Défaut corrigé :
points → bonus → forfaits → diff TD → diff sorties → nom.

Règle à retenir : une colonne visible que le tri ignore est un bug de
lecture, pas un raffinement — le coach voit les deux et en déduit un ordre
qui n'est pas celui appliqué.

`services/league-standings-order` (PUR, calqué sur `cup-standings-order`)
porte la règle ; `services/league.ts` n'en garde que des ALIAS, et un test
l'assert avec `toBe` pour qu'une seconde implémentation ne réapparaisse pas
à côté. Conséquence heureuse : `schemas/league.schemas.ts` tenait un miroir
manuel des slugs « pour éviter une dépendance circulaire » — un module pur
n'important rien, le miroir disparaît.

Trois lectures VOLONTAIREMENT distinctes de la colonne, à ne pas confondre :

| Fonction | Rend | Pour |
|---|---|---|
| `readStoredLeagueTieBreakRules` | la liste TELLE QUE stockée, `null` si rien | les formulaires |
| `parseLeagueTieBreakRules` | l'ordre EFFECTIF, défaut compris | le tri, l'affichage |
| `normalizeLeagueTieBreakRules` | la liste assainie, `null` si vide | l'écriture |

Si un formulaire rechargeait l'ordre EFFECTIF, il figerait le défaut dans la
colonne sans que personne l'ait demandé — et une évolution ultérieure du
défaut ne l'atteindrait plus. Même famille que le `null` à trois états de
`playoffsPublished` : l'absence doit rester lisible COMME absence.

Piège de sens : « forfait décroissant » trie `forfeitPoints` (la colonne
`For`, des points RETIRÉS donc négatifs), pas le COMPTE de forfaits —
`0 > -100 > -200`, le forfaitaire derrière. Trier le compte en décroissant
l'aurait classé devant.

### Une règle de LECTURE échappe au verrou d'édition

`PATCH /leagues/:id` se verrouille dès qu'un match est joué, et c'est juste :
le barème, les rosters autorisés, les règles de bonus réécriraient des points
déjà attribués. L'ordre de CLASSEMENT n'en est pas : il est appliqué au tri,
à la lecture, et rien de persisté n'en dépend. D'où
`PATCH /api/admin/leagues/:id/standings-order` (admin), ouvert à tout moment,
ligue en cours ou archivée comprises.

Route DÉDIÉE plutôt qu'exception dans le handler existant (« si admin ET que
le body ne contient que ce champ ») : chaque route garde un modèle
d'autorisation lisible, et le handler du commissaire n'acquiert pas une
branche conditionnelle sur le CONTENU du body — celle qu'on oublie de
maintenir en ajoutant un champ.

Corollaire d'écran : l'ordre appliqué s'AFFICHE (sous le tableau côté coach,
par ligne dans la console admin avec la mention « (defaut) »). Un départage
invisible est indistinguable d'un bug de tri — c'est exactement comme ça que
celui-ci a été signalé.

### Un écran de réglages NE REDIRIGE PAS quand une partie est gelée

Suite directe, et le défaut que le change précédent a laissé passer. La règle
« l'ordre de classement échappe au verrou » était juste côté serveur, mais
côté écran :

- la fiche de ligue masquait son bouton de réglages dès `hasScoredMatch` ;
- `/leagues/[id]/edit` **redirigeait** vers la fiche dans le même cas.

Résultat : sur une ligue en cours — la vie normale d'une ligue — le
commissaire n'avait AUCUN chemin vers un réglage qu'on lui annonçait
personnalisable. Un réglage sans chemin d'accès est un réglage absent, et
c'est invisible à la relecture du code : le serveur répond parfaitement à une
requête que personne ne peut déclencher.

Règle : quand un verrou ne gèle qu'une PARTIE d'un écran, l'écran reste
ouvert et sert le reste en énonçant ce qui est gelé et pourquoi. Rediriger
transforme un verrou partiel en absence totale de fonctionnalité. Le bloc
partagé (`StandingsOrderField`) est le même des deux côtés, pour que le
panneau réduit ne dérive pas du formulaire complet.

Corollaire d'autorisation : la justification « rien de persisté ne bouge »
vaut pour le COMMISSAIRE autant que pour un admin —
`PATCH /leagues/:id/standings-order` lui est donc ouvert (posture de la coupe,
`PATCH /cup/:id` = commissaire OU admin). Les deux routes partagent une seule
écriture (`setLeagueStandingsOrder`) et un seul schéma Zod.

### Haine (X) : le mot-clé se CHOISIT parmi ceux de l'adversaire

Un joueur porte souvent plusieurs lignées (un Zombie est *Humain*,
*Mort-Vivant* ET *Zombie*) et haïr l'une ou l'autre ne recouvre pas les mêmes
adversaires au reste de la saison. `pickHateKeyword` (premier éligible) reste
le DÉFAUT ; `resolveHateKeyword(csv, preferred)` (moteur, pur) est la
résolution, avec comparaison NORMALISÉE et repli silencieux si le choix n'est
plus éligible.

Même patron que les journaliers et le mort relevé : **le choix est stocké
(`LeagueMatchSheet.hateChoices`), le candidat est dérivé**
(`league-sheet-hate-choices`, pur). Corriger l'auteur d'une sortie change donc
les mots-clés proposés, sans backfill, et une feuille sans choix se valide
exactement comme avant.

Deux pièges du câblage :

- **une seule dérivation des blessures** (`buildSheetInjuryInputs`) et un seul
  prédicat de déclenchement (`hateInjuryTriggersRoll`), partagés par la
  LECTURE (qui propose) et la VALIDATION (qui jette) — sinon la feuille
  propose un choix à un joueur qui ne jettera jamais ;
- **le PATCH fusionne** (`mergeHateChoices`) : chaque coach ne choisit que
  pour SON côté (403 sinon), écraser la colonne effacerait le choix d'en face.

### Reglements de tournoi : base d'abord, moteur en repli

Les « rules packs » (NAF World Cup 2027…) sont EDITABLES en base
(`TournamentRuleset` : `slug` unique + `enabled` + `definition` JSON) et
administrables depuis `/admin/data/tournament-rulesets`. Le registre
`@bb/game-engine` (`TOURNAMENT_RULESETS`) reste la transcription de
reference et le REPLI — meme posture que `Roster.regionalRules` /
`effectiveRegionalRules`.

- Toute lecture passe par `services/tournament-ruleset-repository`
  (`listTournamentRulesets`, `getTournamentRulesetDefinition`), asynchrone
  et caché en process. Ne PAS rappeler `getTournamentRuleset` du moteur
  dans du code applicatif : il ignore les editions admin.
- Le JSON stocke est valide par `schemas/tournament-ruleset.schemas`
  (`parseDefinition`) A L'ECRITURE ET A LA LECTURE. Une ligne invalide est
  ignoree (log + repli moteur), jamais servie.
- Deux pieges du stockage JSON, tous deux couverts par le parser :
  `Infinity` n'existe pas en JSON (la tranche de taxe sans borne se stocke
  `null`, cf. `serializeDefinition`), et la colonne remonte en objet natif
  (PG) ou en chaine (miroir SQLite).
- Le slug de la LIGNE fait foi sur celui du JSON (c'est lui que referencent
  `Team`/`League`/`Cup.tournamentRuleset`) et il ne se renomme pas.
- Cote web, plus aucune lecture du registre : `lib/tournament-rulesets`
  consomme `GET /api/tournament-rulesets` et rehydrate la borne ouverte.
- Le seed cree les lignes manquantes SANS ecraser une edition admin
  (`syncTournamentRulesets`, `force: true` pour reinitialiser).

Une NOUVELLE VERSION d'un pack s'AJOUTE sous un slug propre
(`naf_world_cup_2027_v3` a cote de `naf_world_cup_2027`), elle ne remplace
pas la precedente : equipes, ligues et coupes referencent le slug, et une
ligne deja en base ne recevrait de toute facon pas la nouvelle definition
(le seed ne reecrit jamais). Le V2.1 se desactive en admin quand il ne doit
plus etre propose. Une regle que le pack ajoute devient un CHAMP optionnel de
la definition (V3.0 : `stackReductionPerStarPlayer`, « chaque Star Player
recrute retire un cumul »), jamais un `if (slug === ...)` — absent, les
reglements existants gardent leur comportement, et le quota se lit partout
par `maxTwoSkillPlayersWithStars` (build, ajout de competence, builder web).
Tout test qui suppose un registre a UN reglement casse a l'ajout du suivant :
asserter sur `TOURNAMENT_RULESET_SLUGS`.

Un reglement ne vaut que s'il est applique a CHAQUE chemin qui change ce
qu'il contraint, pas seulement a la creation : le recrutement d'un Star
Player sur une equipe existante ne le consultait pas du tout (bannis, taxe,
roster ferme). `services/tournament-star-player-rules` porte la decision
(`decidePackStarChange`, pure) pour le recrutement, le renvoi et la liste des
recrutables. Le pool stocke (`Team.startingPspPool`) etant « tier − taxe », un
changement de Star Players le deplace de l'ECART de taxe dans la meme
transaction, et un renvoi la rend — il n'est jamais refuse.

Les fonctions PURES du moteur (bareme de competences, quota de cumul, taxe
Star Players, `validateTournamentSkillPlan`, `resolveTournamentEliteSkills`)
sont inchangees : elles prennent la definition en argument.

### Referentiels « base d'abord » : le catalogue compile est un REPLI

Lot 6 (audit statique vs base) a sorti du code les dernieres donnees de catalogue.
Le patron est TOUJOURS le meme, calque sur `tournament-ruleset-repository` :

| Donnee | Table | Repository | Repli compile |
|---|---|---|---|
| Coups de pouce | `Inducement` | `services/inducement-repository` | `INDUCEMENT_CATALOGUE` |
| Bareme d'avancement | `AdvancementCost` + `CharacteristicValue` + `RulesetConfig` | `services/advancement-schedule-repository` | `DEFAULT_ADVANCEMENT_SCHEDULE` |
| Regles speciales / Ligues | `TeamSpecialRule`, `RegionalLeague` | `services/team-rules-catalogue` | `TEAM_SPECIAL_RULES`, `REGIONAL_LEAGUES` |
| Univers des rosters | `Roster.slug` | `services/roster-catalogue` | `ALLOWED_TEAMS` |

Regles qui vont avec, et qu'il faut respecter pour tout nouveau referentiel :

1. **Le moteur ne lit pas Prisma.** Le serveur RESOUT le catalogue et le PASSE :
   `InducementContext.catalogue`, `AdvancementSchedule` en dernier parametre de
   `getNextAdvancementPspCost` / `surchargeForAdvancement`, `TeamRulesCatalogue` en
   dernier parametre des resolveurs de `public-rosters`. Le defaut de ce parametre
   est le catalogue compile : les fonctions restent PURES et testables sans base.
2. **Pas de fonction dans une definition de catalogue.** Les 4 `canPurchase` des
   coups de pouce (des closures) sont devenues des champs
   (`requiresAnyRule` / `requiresRoster` / `requiresApothecary`) evalues par
   `canPurchaseInducement(def, ctx)` — c'est ce qui les rend stockables.
3. **Une ligne incoherente n'est jamais servie a moitie** : cout negatif, plafond nul,
   bareme a trous ⇒ on ignore la ligne (ou le type entier) et on journalise, sinon un
   avancement devient gratuit ou un coup de pouce disparait du panier sans le dire.
4. **Le slug reste un contrat de code.** Une ligne creee en admin avec un slug inconnu
   du moteur est un pur libelle : elle se paie et s'affiche mais n'a AUCUN effet en
   match. L'API le dit (`wired` / `knownToEngine`), la console l'affiche.
5. **Cache court + `invalidate<X>Cache()`** appele par toutes les routes d'ecriture
   admin (TTL 5 min en prod, 0 ailleurs).
6. **Colonnes nullables, seeds create-if-missing.** `prisma/migrations/` est gitignore
   (`db push` en prod) : aucune colonne ajoutee ne peut etre backfillee. Elle est donc
   nullable et lue avec repli, et le seeder la renseigne SANS jamais ecraser une valeur
   deja posee (`sync-catalogue-columns`, `sync-team-rules`, `sync-inducements`,
   `sync-advancement-costs` ; `force: true` pour reinitialiser depuis le moteur).

Piege associe : `Roster.budget` est le budget **BB11**. Le defaut de construction passe
par `defaultBuildBudgetK(rosterBudgetK, format)` (`@bb/game-engine`, partage serveur ↔
builder web) — pour tout format autre que BB11, c'est le plafond du FORMAT qui gouverne,
sinon une equipe Sevens partirait avec 1000 kpo au lieu de 600.

### Ligues regionales d'un roster : UNE seule source (Roster.regionalRules)

Les Ligues d'un roster existent a deux endroits : la colonne editable
`Roster.regionalRules` (admin, servie par la fiche publique `/teams/[slug]`)
et la table canonique `TEAM_REGIONAL_RULES_BY_RULESET` du moteur. Des qu'un
admin edite la colonne, les deux divergent — bug observe sur les Halflings :
la fiche annoncait 2 Ligues, le selecteur de creation d'equipe en proposait 3.

Regle : `services/roster-regional-rules.effectiveRegionalRules` (base sinon
repli sur le catalogue du moteur) est LA resolution ; tout consommateur en
part. `getRegionalLeagueOptions(roster, ruleset, declaredRules)` accepte cette
liste et s'y limite. `getRosterFromDb` l'expose dans
`RosterPayload.regionalRules` pour les flux qui n'ont que le slug.

```ts
const declaredRules = effectiveRegionalRules(
  row.regionalRules, row.slug, ruleset,
).rules;
getRegionalLeagueOptions(row.slug, ruleset, declaredRules);
```

Restent des REGLES (pas des donnees editables), portees par le moteur :
les alignements conditionnes par la Ligue (`CONDITIONAL_GRANTS` — Nordiques
+ Clash du Chaos ⇒ Favori de Khorne) et les Ligues que la table ne sait pas
exprimer (`IMPLICIT_LEAGUES` — le Clash du Chaos des Nordiques).

### Upload de binaire : trois gardes, jamais le Content-Type client

Quatre flux d'upload partagent exactement le meme squelette — images du blog
(`utils/blog-upload`), logos d'equipe (`utils/team-logo-upload`), images de
joueurs (`utils/player-image-upload`) et documents officiels de competition
(`utils/competition-document-upload`). Tout nouvel upload le reprend :

1. **Corps binaire brut** (`express.raw({ type: () => true, limit })`), pas de
   multipart. La limite est portee par le PARSER : un depassement rend un 413
   JSON propre avant toute lecture complete en memoire. Le handler narrow par
   `Buffer.isBuffer(req.body)` — pas de cast, la garde `no-raw-body-cast`
   interdit `req.body as`.
2. **Type par magic bytes**, jamais le `Content-Type` ni l'extension (une
   archive ZIP renommee `.pdf` doit sortir en 415).
3. **Nom de fichier genere cote serveur** (`<slug>-<alea>.<ext>` via
   `safeNameBase`) : aucune portion du nom client ne survit. La SUPPRESSION
   revalide le nom (regex + confinement `path.resolve`) avant tout `unlink`.

Le binaire va dans un dossier resolu **a l'appel** (`getXUploadDir()`, jamais
fige a l'import — c'est ce qui rend l'override par env testable), servi par
`express.static` monte AVANT le rate limiter et le mode maintenance.

Piege propre a un upload adosse a une table : ecrire le fichier PUIS la ligne,
et retirer le binaire si l'insert echoue — un fichier sans ligne est invisible
de l'admin, donc impossible a purger. A la suppression, l'ordre s'inverse
(ligne d'abord, binaire ensuite en best-effort) pour ne jamais lister un
document sans fichier.

### Une COUPE est une ligue moins ses effets — jamais un second code

Une rencontre de coupe se saisissait dans un `LocalMatch` (journal d'actions
libre), une rencontre de ligue sur une feuille de match. Deux mécaniques pour
la même chose : un correctif de feuille ne profitait qu'à la moitié des
compétitions. La feuille (`LeagueMatchSheet`) est désormais POLYMORPHE
(`pairingId` XOR `cupPairingId`, cf. le patron ci-dessous) et le MÊME service
la sert des deux côtés.

Ce qui rend la généralisation tenable sans toucher les ~4 000 lignes du
service : toutes ses fonctions prennent `{ pairingId }`, et
`resolveCompetitionPairing` (`services/competition-match-sheet-context`)
cherche la rencontre dans `LeaguePairing` PUIS `CupPairing` — les `cuid()`
sont uniques d'une table à l'autre. Seuls les trois helpers qui relisaient
encore le pairing prennent le contexte au lieu d'un id.

La différence de compétition est un JEU DE RÈGLES nommé, pas un
`if (kind === "cup")` disséminé :

```ts
export const CUP_SHEET_RULES: CompetitionSheetRules = {
  sppEnabled: false, injuriesPersisted: false, economyEnabled: false,
  advancementsEnabled: false, purchasesEnabled: false, firingsEnabled: false,
  resurrection: true, // roster d'INSCRIPTION rejoué à chaque ronde
};
```

Il est SERVI à l'UI (`competitionRules`), qui masque ses panneaux sans avoir à
redéduire la règle. Le jour où une ligue amicale voudra « sans blessures »,
c'est une constante de plus, pas une branche de plus.

Corollaire côté classement : celui d'une coupe est DÉRIVÉ de ses `LocalMatch`.
Plutôt que d'apprendre à trois lectures (classement, podiums, classements
individuels) à lire aussi une feuille, la validation MATÉRIALISE la rencontre
en `LocalMatch` complété + `LocalMatchAction` — exactement ce que la ligue
fait avec son `Match` offline synthétique. L'invalidation le supprime, et le
classement revient de lui-même. Doc :
[`docs/cup-match-sheet.md`](./docs/cup-match-sheet.md).

Piège de nommage : `LeagueMatchSheet` GARDE son nom malgré son rôle élargi.
`db push` traite un renommage de modèle comme DROP + CREATE — le renommer
perdrait toutes les feuilles de prod.

### Un résultat se saisit à UN seul endroit — le reste se coupe, pas se range

Une rencontre de coupe offrait DEUX chemins vers le même résultat : la
feuille de match (le chemin conforme, partagé avec la ligue) et la création
d'une « partie offline » (`LocalMatch`, journal d'actions saisi à la main).
Les deux écrivaient, aucun des deux ne disait lequel faisait foi — d'où la
confusion côté coachs, et des correctifs de feuille qui ne profitaient qu'à
la moitié des saisies.

Règle : dès qu'un second chemin de saisie apparaît, il se **ferme**, il ne se
déplace pas dans un sous-menu. Concrètement (2026-09-11) : plus aucun bouton
ni lien de coupe vers `/local-matches`, et la brique entière passe derrière
`OFFLINE_MATCH_FLAG` (`offline_match`), OFF par défaut.

Trois précautions qui vont avec un gate de ce genre :

- **Gate NORMAL, pas kill-switch.** `KILL_SWITCH_FLAGS` est réservé aux flags
  dont « ON » BLOQUE. Laisser celui-ci dehors fait que
  `FEATURE_FLAGS_FORCE_ENABLED` (e2e-api, e2e-ui, intégration) continue
  d'ouvrir les routes : les suites existantes gardent leur valeur au lieu de
  virer au 403 en masse.
- **Le client ne voit que les clés PRÉSENTES EN BASE.**
  `listEnabledKeysForUser` renvoie `flags.map(...)` sur les lignes de la
  table, force-enabled ou pas : un flag absent de la table est vu « OFF » par
  l'UI même en CI. D'où la clé ajoutée au seed de `/__test/seed-rosters` (ON,
  pour les suites) **et** à `seed.ts` (OFF, pour la prod).
- **Gater la ROUTE, pas le service.** `LocalMatch` reste écrit par la
  validation d'une feuille de coupe (matérialisation dont le classement
  dérive) : le gate est posé au montage de `/local-match`, ce qui ferme la
  saisie manuelle sans toucher ce chemin.

Corollaire d'affichage, même famille : un bandeau qui décrit une RÈGLE
(l'appariement d'une ronde) doit suivre la règle sélectionnée — le bandeau
des rondes annonçait « système suisse » en permanence, y compris après un
choix « Tirage au sort ». Et hors sélection il reste NEUTRE : une coupe
panache les systèmes d'une ronde à l'autre, c'est le badge de chaque ronde
qui tranche.

### Coups de pouce de coupe : `build` / `match` / `none`

Une coupe rejoue son roster d'inscription à chaque ronde. Les coups de pouce
s'y achètent donc à UN de trois moments, porté par `Cup.inducementMode`
(`services/cup-inducement-mode`, pur) : à la création de l'équipe (`build`,
sur le budget d'or, table `TeamInducement`, figés dans le snapshot
d'inscription), en avant-match (`match`, comme en ligue) ou jamais (`none`).
Change OpenSpec `cup-build-inducements`, doc
[`docs/cup-composition-rules.md`](./docs/cup-composition-rules.md).

- **Défaut différent pour l'existant et le neuf** (cf. piège dédié) :
  colonne nullable sans `@default`, `null` = `match` ; `POST /cup` écrit
  `build` pour une coupe BB11 neuve. Règlement de tournoi ⇒ `build` imposé ;
  Sept ⇒ `build` refusé. Le mode servi (`rulesConfig.inducementMode`) est
  l'EFFECTIF, le formulaire web en est un miroir pur (`cups/inducement-mode`).
- **Un seul catalogue de build** (`buildInducementCatalogue`), servi au
  builder ET relu par `POST /team/build` qui tarife lui-même — un prix client
  est ignoré. Même catalogue pour l'inscription telle quelle
  (`inducement_not_allowed`) : les trois ne peuvent pas diverger.
- **Le règlement reprend la main sur les prix** : `applyPackInducementRules`
  applique la remise d'équipe (`discountCost`, ex. Pots-de-vin Gobelins à
  50 000 po) et le plafond « Arme Secrète » — un prix de pack qui écrase la
  remise du moteur fait payer le plein tarif aux équipes qui y ont droit.
- **Sous règlement, l'or non dépensé est perdu** (`treasuryCredit` = 0).
- **La liste du commissaire fait foi, règlement compris**
  (`resolveCupInducementList`) : `null` = liste par défaut (règlement, sinon
  catalogue), `[...]` = exactement ces coups de pouce — ceux que le règlement
  ne liste pas sont des AJOUTS au prix du catalogue —, `[]` = aucun. D'où un
  parseur qui distingue `[]` de `null`, et une liste égale au défaut
  enregistrée `null` (elle suit alors les éditions admin du règlement). Les
  LIGUES gardent l'intersection (`resolveLeagueInducementList`). Piège
  rencontré : la feuille d'une coupe en avant-match ignorait la liste
  (`loadLeagueInducementRules` ne lisait que le règlement) — tout lecteur de
  coups de pouce d'une coupe part de la résolution.

Piège principal — **la trésorerie fictive d'une coupe** : une équipe porte la
trésorerie de sa vie hors coupe, et la résurrection la rejouerait à chaque
ronde. `buildMatchSheetReference` la met donc à 0 en coupe et n'y applique ni
bonus d'outsider ni dépense : le budget d'avant-match d'une coupe en `match`
est l'écart de VEA seul. Corollaire de feuille : les Star Players du roster
d'inscription (`star-<side>-<slug>`, `registered: true`) sont dérivés à la
lecture du SNAPSHOT (`registeredStarPlayerSlugs`) et fusionnés avec ceux
d'avant-match — une équipe construite avec Morg ne le perd plus à la feuille.

### Le placeholder d'un bracket, c'est `home === away`

`CupPairing.homeTeamId` / `LeaguePairing.homeParticipantId` sont NOT NULL : une
finale créée avant que la seconde demie soit jouée n'a AUCUN moyen d'écrire
« inconnu ». La convention (ligue puis coupe) est donc que le premier qualifié
occupe les DEUX côtés, le second l'écrasant à son arrivée — `placeholder` est
DÉRIVÉ à la lecture, sans colonne dédiée. `awayTeamId: null` n'était pas
disponible : il veut déjà dire EXEMPT (`status: "bye"`).

Corollaire côté écran : toute relecture des têtes de série courantes doit
compter un placeholder UNE fois (`currentSeeds`), sinon l'éditeur propose un
bracket où deux têtes sont la même équipe.

Le moteur de bracket lui-même est UNIQUE pour les deux compétitions
(`services/bracket-seeding` — croisement des têtes, carte d'avancement,
sélection depuis les quotas de poule). Il ne manipule que des identifiants
opaques : la coupe lui passe des `teamId` là où la ligue passe des
`participantId`. `league-playoffs` l'importe ET le ré-exporte, donc l'extraction
n'a touché aucun appelant.

### Gater un contenu, c'est gater TOUTES ses lectures

Le bracket non publié était masqué par `getCupBracket`… et annoncé par le
CALENDRIER (`GET /cup/:id`), qui sert lui aussi les rondes. Un flag de
publication ne vaut que si chaque lecture qui expose l'entité le consulte —
c'est la même règle que pour les rounds `kind=playoff` d'une ligue.

L'exception qui va avec : un CALCUL n'est jamais gaté. `computeCupStandings`
reste assis sur TOUTES les rondes (`cupByesByTeamId(allRounds)`) — masquer une
ronde ne doit pas changer les points d'un exempt. D'où deux listes distinctes
dans le même handler, et un helper PUR (`visibleCupRounds`) pour que la règle
soit testable sans Prisma.

### Une ligue PRIVÉE est INVISIBLE (404), pas interdite (403)

`League.isPublic = false` n'était qu'un filtre de listing : toute lecture par
id (détail, saison, classement, poules, classements individuels, récap,
bracket, feuille de match, rosters, documents) servait la ligue à n'importe
quel compte connaissant l'id — et plusieurs sans compte du tout. Règle
(2026-09-11, change `private-league-visibility`) : une ligue privée n'existe
que pour son commissaire, les admins, les coachs inscrits (toute saison, tout
statut) et les coachs invités (`LeagueInvitation.status = pending`). Pour les
autres, elle est INTROUVABLE.

- **Une seule résolution**, `services/league-access` : `isLeagueVisibleTo`
  (pur), `canViewLeagueRow` (ligne déjà chargée — pas de seconde requête),
  `findVisibleLeague` / `findVisibleSeasonLeague` / `isLeaguePairingHiddenFrom`
  (par id de ligue, de saison, de rencontre). Côté route, les gardes
  `ensureVisibleLeague` / `ensureVisibleSeason` / `ensureVisiblePairingLeague`
  répondent le 404 elles-mêmes. Toute NOUVELLE lecture d'une ligue par id
  commence par l'une d'elles.
- **404, jamais 403, avec le MÊME message qu'une ressource inexistante** :
  un « réservé aux membres » confirme que l'id existe. Le 403 reste pour ce
  qui est visible mais interdit (rosters d'une ligue publique à un non-inscrit).
- **Une lecture ouverte passe par `optionalAuthUser`, jamais par rien** :
  sans middleware, une ligue privée ne peut être servie à PERSONNE (pas
  d'identité) — c'est ce qui a rendu poules, classements et récap
  « publics » au sens fort. `optionalAuthUser` garde l'accès sans compte
  pour une ligue publique.
- **Les listings appliquent la même règle en `where`** (`listLeagues`,
  `listThemedSeasons`) : un listing qui ne filtre pas expose les noms.
- **La feuille de match est polymorphe** (ligue XOR coupe) : la garde cache
  les rencontres d'une ligue OU d'une coupe invisible ; un id inconnu passe
  au service. Les coupes privées suivent la même règle depuis le 2026-11-15
  (404, cf. « Une visibilité par compétition »).

Pièges de test : une fixture de ligue SANS `isPublic` est vue PRIVÉE
(`undefined` est faux) — les fixtures de route portent `creatorId` +
`isPublic` ; et un `describe` en `clearAllMocks` garde un `mockResolvedValue`
d'un test à l'autre (préférer `mockResolvedValueOnce`). Le test de référence
est `routes/league-access.test.ts` : chaîne Express réelle, JWT réels signés
avec `JWT_SECRET`, Prisma mocké, en table sur dix lectures.

### « Mes compétitions » : UNE résolution, incluse dans la visibilité

« Créée par moi ou une de mes équipes y est inscrite » était réécrit quatre
fois (listing des ligues, listing et archives des coupes, garde de
visibilité), avec des variantes : équipe retirée comptée d'un côté, équipe
supprimée exclue de l'autre (pré-chargement des équipes `deletedAt: null`).
Règle (change OpenSpec `my-competitions`) : `services/competition-membership`
est LA résolution — `leagueMineWhere` / `cupMineWhere` (filtres Prisma PAR
RELATION `team: { ownerId }`, retrait et équipe supprimée compris, ni
invitation ni rôle admin) et `buildViewerRoles` (pur : commissaire,
`active | withdrawn | former | null`, équipes de l'édition courante).

- **La visibilité se COMPOSE à partir de « à moi »** (`leagueVisibleClauses`,
  `cupVisibleClauses` = publiques + à moi [+ invitations]) : « à moi ⊆
  visible » tient par construction et se teste sur le `where`.
- **`scope=mine` filtre côté SERVEUR** (`GET /leagues`, `GET /cup`) : la
  liste des ligues est paginée, un filtre client ne trierait que la page.
  Valeur inconnue = 400 (`validateQuery`).
- **Le rôle se SERT, il ne se reconstruit pas** : `viewerRoles` sur chaque
  élément (`services/competition-viewer-roles`) — ligues : UNE requête de
  participations + un `groupBy` du numéro de saison max ; coupes : lu dans
  les inscrits que le listing charge déjà. Jamais par élément, jamais côté
  web.

Tout nouvel écran « mes ligues / mes coupes » (et la future page
`/me/competitions`) en part.

### Pronostics : le RÉSULTAT se stocke, la clôture s'écrit une fois

Pick'em de ligue (`CompetitionPrediction`, change `league-match-predictions`,
doc [`docs/roadmap/sessions/2026-09-27-league-predictions.md`](./docs/roadmap/sessions/2026-09-27-league-predictions.md)).
Quatre règles qui ne se voient pas en lisant un seul fichier :

- **On copie le résultat, jamais des points.** Le règlement écrit l'issue et
  le score RÉEL sur chaque pronostic ; note et points sont recalculés à la
  lecture (`league-predictions-rules`, pur). Un changement de barème ne
  laisse aucun compteur périmé (cf. « un correctif de calcul ne corrige pas
  un compteur persisté »). Forfaits et annulations ne s'écrivent pas : le
  statut du pairing les sort du classement.
- **Le règlement vit dans l'entonnoir** `recordLeagueMatchResult` (le score
  n'existe pas sur `Match`), la reversion dans `reverseOfflineLeagueResult`.
  Les côtés se lisent par PARTICIPANT, pas par la convention « A = domicile ».
- **La clôture est write-once** (`LeaguePairing.predictionsClosedAt`,
  `updateMany … where null`) : premier évènement, première soumission,
  résultat, forfait, clôture manuelle. La dériver de la feuille la rouvrirait
  à chaque `removeEvent` / `unsubmitByCoach`. Une invalidation remet les
  pronostics EN ATTENTE sans rouvrir la rencontre : le résultat a été vu.
  Corollaire : une valeur write-once ne s'écrit que si la rencontre est
  OUVERTE. Posée sur une rencontre fermée pour une raison PASSAGÈRE (play-off
  non publié, ligue archivée, date prévue passée), elle survivrait à sa
  raison — bracket publié ou date reportée, la rencontre resterait close.
- **Tout chemin qui complète une journée appelle
  `notifyRoundPredictionResults`** — résultat, forfait
  (`maybeCompleteRoundAndSeason`), clôture de saison. Le bilan réclame
  `LeagueRound.predictionsNotifiedAt` AVANT d'envoyer : une journée n'est
  notifiée qu'une fois, même invalidée puis revalidée.

Piège d'import associé : la chaîne des résultats (`league-match-sheet`,
`league-match-result`, `league-offline-edit`, `league-forfeit`,
`league-scheduler`) n'importe QUE les modules légers
`league-predictions-settlement` / `league-predictions-core`. Le service des
routes (`league-predictions`) tire `league-access` → `services/league` → la
chaîne elle-même : le cycle ne casse rien au typecheck, il court-circuite les
mocks de test (un `vi.mock` de `recordOfflineLeagueResult` ignoré).

### Ce qu'on CONSULTE autour d'une coupe suit la ligue

« Une coupe est une ligue moins ses effets » valait pour la SAISIE, pas pour
ce qu'on lit autour (audit du 2026-10-17, change `cup-league-parity`) : rosters
introuvables, ni pronostics, ni page de stats, feuilles soumises affichées
« À jouer », notification « ? vs ? » vers une URL de ligue. Règles qui en
sortent :

- **La fiche de roster d'une coupe montre le roster d'INSCRIPTION**
  (`CupParticipant.rosterSnapshot`, celui que rejoue chaque rencontre), pas
  l'équipe en direct, avec les stats DÉRIVÉES des `LocalMatch` de la coupe
  (`services/cup-team-roster`, pur ; repli `live` annoncé sans snapshot). Même
  porte que `GET /cup/:id`. Mise en page (`components/TeamRosterPanel`) et méta
  d'affichage (`services/team-roster-view`) PARTAGÉES avec la ligue.
- **Tout nom d'équipe d'une compétition mène à son roster**
  (`TeamRosterLink competition=…`, `teamRosterHref(kind, …)`). Un nouvel
  affichage de nom d'équipe en coupe sans lien est un oubli.
- **Le pronostic est POLYMORPHE** (`CompetitionPrediction.pairingId` XOR
  `cupPairingId`, patron de `LeagueMatchSheet`). Toute lecture de pronostics
  de LIGUE filtre `pairingId: { not: null }` — une prédiction de coupe n'a
  pas de saison. Côté coupe, les crochets vivent dans la feuille commune
  (clôture au 1er évènement / à la 1re soumission, règlement à la validation,
  dérèglement à l'invalidation) et le bilan de ronde part aussi d'une
  annulation qui complète la ronde. Membres = commissaire + propriétaires des
  inscrits ; `Cup.predictionsScope` `null` = `off`, la création écrit
  `members`.
- **Les composants web se paramètrent par `competition`**, ils ne se clonent
  pas : chemins d'API, « Ronde N », « membres de la coupe », portée. Une coupe
  tient ses rondes sur UNE page de pronostics, ancres `pronos-ronde-N`.
- **Le palmarès d'une coupe se dérive** (`cups/[id]/cup-champion`, pur) :
  vainqueur de la finale (pas de nul), sinon premier d'une coupe CLOSE ;
  Oracle = même règle que `leaderboardLeaders`.

Piège de test : un test de page qui mocke `apiRequest` par UNE valeur
constante casse dès que la page gagne une lecture (`{ teams: [] }` servi aux
pronostics ⇒ `view.rounds is not iterable`). Mocker par chemin.

### Poules : rondes COMMUNES, appariement par groupe

Une ronde reste une ronde de la compétition (contrainte unique
`(cupId, roundNumber)`) ; c'est l'APPARIEMENT qui se fait poule par poule,
chaque groupe passant par le moteur avec son classement et son historique. Une
ronde par poule aurait dupliqué les numéros et obligé chaque lecture
(calendrier, suppression de la dernière ronde, garde-fou « ronde précédente
close ») à raisonner par poule.

Conséquence : une ronde porte PLUSIEURS exempts (un par groupe impair) — d'où
`CupRoundPlan.byes` en LISTE. Et le classement par poule est une PROJECTION du
classement général (`groupCupStandingsByPool`), jamais un second tri : deux
tris auraient divergé au premier critère de départage oublié.

La fenêtre d'édition se ferme sur la PREMIÈRE RONDE, pas sur le statut (une
coupe passe `en_cours` à la validation, bien avant) — sauf le QUOTA de
qualifiés, qui ne gouverne que le seeding et reste corrigeable. Doc :
[`docs/cup-pools-and-playoffs.md`](./docs/cup-pools-and-playoffs.md).

Même règle en LIGUE depuis le 2026-10-07 (change
`playoff-pool-quota-clarity`) : `updatePool` n'appliquait que
`ensureSeasonEditable`, un quota faux devenait définitif au démarrage. Un
patch qui ne porte QUE `qualifiesForPlayoffs` passe par `ensureQuotaEditable`
— saison non clôturée, aucun tour de bracket (`kind = "playoff"` OU
`bracketSlot`), même fenêtre que la taille du bracket. Bornée au bracket, pas
à la clôture : après, le badge « N qualifié(s) PO » contredirait le bracket
affiché, et le levier est l'éditeur de participants.

Piège d'affichage voisin : `poolQualification.totalQualified` est la SOMME
des quotas. Affichée sous « Qualifiés par poule », deux poules à 4 se
lisaient « 8 par poule ». Le résumé (`summarizePoolQualification`, moteur de
bracket partagé) sert aussi le détail par poule ; un total s'annonce comme un
total, et une taille de bracket en nombre d'ÉQUIPES (« Quarts de finale
(8 équipes) » — les huitièmes, 16 équipes, n'existent pas).

Le GROUPEMENT par poule (calendrier, classement) est lui aussi commun aux deux
compétitions : `lib/competition-pools.groupByPool` prend un `poolIdOf` en
argument et ne connaît aucun des deux modèles — la ligue lit la poule par son
PARTICIPANT, la coupe par son ÉQUIPE. Deux règles à ne pas perdre :

- **`null` veut dire « à plat »**, pas « un seul groupe ». Quand une seule
  poule est représentée, on ne coiffe pas la journée d'un bandeau qui
  n'apprend rien — et c'est ce qui rend le groupement invisible sur les
  compétitions sans poule, donc sur tout l'existant.
- **Une ronde de BRACKET ne se groupe jamais.** Une finale oppose par
  construction les qualifiés de deux poules ; la rattacher à celle de son
  équipe à domicile serait faux. Cette règle-là vit dans l'adaptateur de la
  coupe, pas dans le moteur : la ligue n'en a pas besoin, son bracket vivant
  dans un écran séparé.

### Un tirage au sort, c'est un appariement suisse sur un ordre mélangé

`generateSwissRound` apparie DANS L'ORDRE qu'on lui donne, en évitant les
rematches (retour arrière), en faisant tourner l'exempt et en équilibrant les
réceptions. `random-pairing` ne réécrit donc rien : il mélange (Fisher-Yates
piloté par une graine) et délègue.

La graine est `<cupId>:<roundNumber>`, jamais `Math.random()` : le tirage est
REJOUABLE (un double clic ne produit pas deux rondes, une ronde supprimée puis
régénérée revient à l'identique) et deux rondes d'une même coupe ne partagent
pas leur ordre.

### Retirer une équipe d'une coupe : l'inscription, jamais l'historique

Le commissaire ne pouvait retirer AUCUNE équipe (`unregister` réservé au
propriétaire, inscriptions ouvertes). `services/cup-team-removal` décide en PUR
(`decideCupTeamRemoval`) : propriétaire tant que les inscriptions sont
ouvertes, commissaire ou admin tant que la coupe n'est ni terminée ni
archivée, admin + `force` au-delà. Trois règles qui ne se voient pas en
lisant un seul fichier :

- **Suppression de `CupParticipant`, pas de statut « retiré »** : un statut
  aurait dû être appris par la quinzaine de lectures des inscrits (rondes,
  poules, bracket, pronostics, verrou d'équipe…). Les rencontres référencent
  l'ÉQUIPE, et le classement est DÉRIVÉ des matchs : l'équipe retirée y garde
  ses résultats, ses adversaires leurs points, et les générateurs de ronde
  (partis des inscrits) ne l'apparient plus.
- **« Au classement » ≠ « inscrite »** : `services/cup-withdrawn-teams`
  (pur). `registeredStandings` pour ce qui ne vaut que pour les inscrits
  (têtes de série du bracket — une équipe retirée bien classée était
  qualifiable —, classements par poule) ; `flagWithdrawnStandings` pour
  l'écran (`withdrawn: true`, badge « retirée », pas de lien de roster). Tout
  nouveau lecteur du classement qui sélectionne des ÉQUIPES en part.
- **Une rencontre ouverte bloque le retrait** (`409`), quel que soit
  l'acteur : forfait (l'adversaire gagne) ou annulation (personne ne marque)
  est un choix du commissaire, pas du code.

Même vague, côté feuille : l'option de coupe **double validation**
(`Cup.sheetDoubleValidation`, cf. `docs/cup-match-sheet.md`) vit dans
`CompetitionSheetRules.doubleValidation` — le jeu de règles reste le seul
endroit qui distingue une coupe d'une ligue. Piège découvert en la câblant :
les boutons de soumission suivaient `viewerRole`, qui vaut `commissioner` pour
le créateur même quand il JOUE ; ils suivent désormais le côté du viewer.

### Le Fan Dévoué offert est une règle de LIGUE : accordé à l'inscription, repris au départ

Le site offrait le premier Fan Dévoué à TOUTE équipe construite (builder,
coupe, création depuis un roster, IA) et facturait `n − 1` fans partout.
C'est une règle de ligue : hors compétition et en coupe, chaque fan se paie
(0 par défaut). Change OpenSpec `league-only-free-dedicated-fan`.

- **Le compte stocké ne se lit qu'avec son marqueur.** `Team.leagueFreeFan
  Boolean?` à trois états, sans `@default` : `null` = équipe antérieure (son
  fan offert est DÉJÀ dans `dedicatedFans`), `false` = aucun (écrit par la
  création), `true` = accordé par une inscription en ligue. Sans lui,
  `dedicatedFans = 1` veut dire « 1 offert » ou « 1 acheté », et une équipe
  historique recevrait un SECOND fan en rejoignant une ligue. Tout calcul de
  coût ou de minimum passe par la règle pure `@bb/game-engine`
  `dedicated-fans` (`dedicatedFansPurchaseCost`, `minDedicatedFans`…), jamais
  par un `n − 1` ou un `|| 1` : 0 fan est un compte légitime.
- **Octroi à l'inscription, reprise au départ, PAR inscription.**
  `services/league-free-fan` : `addParticipant` accorde (+1 fan, ou le prix
  d'un fan en trésorerie au plafond) dans la même transaction que
  l'inscription, et l'inscription mémorise ce qu'elle a accordé
  (`LeagueParticipant.freeFanGrant` / `freeFanRefund`). Retrait, suppression
  par le commissaire et suppression de la ligue passent par
  `withLeagueFreeFanRevoked`, qui reprend EXACTEMENT cela (jamais de compte
  négatif : un remboursement dépensé se reprend en fan) — ou le TRANSFÈRE à
  une autre inscription de l'équipe si elle reste en ligue. Quitter une
  seconde saison ne retire donc pas le fan accordé par la première.
- **Tout nouveau chemin qui crée ou supprime une inscription de ligue** passe
  par ces deux points d'entrée, et tout nouveau chemin de création d'équipe
  écrit `leagueFreeFan: false` (un oubli retombe sur `(1, null)`, la
  sémantique historique, grâce au `@default(1)` conservé de `dedicatedFans`).
- Pas de rattrapage de l'existant (décision du propriétaire, 2026-10-24) :
  les équipes `null` gardent leur compte, à l'inscription comme au départ.

### Rattachement POLYMORPHE : deux FK nullables, invariant tenu par le service

`CompetitionDocument` s'accroche a une ligue OU a une coupe
(`leagueId` XOR `cupId`, les deux nullables). Deux tables auraient duplique une
regle metier identique des deux cotes — elle aurait derive. Deux FK nullables
gardent les cascades Prisma natives et laissent UNE table a administrer.

L'invariant « exactement une des deux FK renseignee » n'est pas exprimable en
Prisma : il est tenu par le service, qui doit rester le **seul chemin
d'ecriture** (`services/competition-documents.ts`). Corollaire cote lecture :
la famille se deduit de la FK presente (`row.leagueId ? "league" : "cup"`),
jamais d'une colonne de type dupliquee qui pourrait mentir.

Meme logique cote routes : un seul jeu de handlers monte sur
`/api/competitions/:kind/...` (`kind` = `leagues` | `cups`) plutot que des
routes clonees dans `league.ts` et `cup.ts`. Doc :
[`docs/competition-documents.md`](./docs/competition-documents.md).

### Notification interne = effet secondaire jamais bloquant, hors preferences push

`services/in-app-notifications.ts` est l'HISTORIQUE (table `Notification`)
qui complete les canaux de livraison (push, e-mail). `createInAppNotification`
ne throw jamais (echec journalise → `null`), et se branche AVANT le controle
de preference push dans `push-notifications` : un coach qui a coupe le push
garde ses notifications. Les lectures (`markNotificationRead`,
`markAllNotificationsRead`) portent `userId` dans le WHERE — la notification
d'un autre est un 404, jamais une fuite. Cote web, `useNotifications()` est
un hook no-op hors provider (cf. « Provider global avec hook no-op
fallback »), et la page `/me/notifications` marque lu a l'affichage. Doc :
[`docs/notifications-in-app.md`](./docs/notifications-in-app.md).

Meme famille : `services/competition-lifecycle.ts` (archiver / supprimer une
ligue ou une coupe par son commissaire) resout les destinataires AVANT un
`delete` en cascade et notifie APRES sa reussite — jamais d'annonce d'une
suppression qui a echoue.

### Thèmes de dés : le thème DESSINE, le contexte RÉSOUT

Toute face de dé passe par `BlockDieIcon` / `D6Icon` / `NumberDieIcon`
(`apps/web/app/components/dice/`) côté site, et par `BlockDiceIcon` /
`SkinnedPipFace` côté match en ligne (`@bb/ui`) — jamais par un SVG, un
emoji 🎲 ou un chiffre posé à la main : c'est ce qui applique le thème du
coach (`User.diceTheme`, flag `dice_themes`). Hors flag, anonyme ou en
erreur : le dé ORIGINAL or & charbon (PNG de `public/images/dices/`).

- **Un seul registre de RENDU, dans `@bb/ui/dice`** (`DICE_SKINS` : dossier des
  PNG + palette). Le site en dérive ses renderers (`themes/registry.ts`) ; le
  `DiceThemeProvider` pose aussi le `DiceSkinProvider` pour que la popup de
  choix de blocage, le journal, la popup de résultat et le dé animé Pixi
  suivent le thème. Le site importe `@bb/ui/dice` (alias dédié du tsconfig
  de base), JAMAIS le barrel `@bb/ui` pour un dé : il tirerait Pixi.
- **Les dés numériques n'ont pas de PNG** : D6 à points et dés chiffrés
  (D3/D8/D16/2D6) sont dessinés dans la palette du skin. Au-delà de 6, chiffré.
- **Taille d'image** : passer `px` (taille affichée) — 64/128/320 px chargé en
  conséquence ; `loading="lazy"` dès qu'on liste les 36 thèmes.
- **Ajouter un thème** = ses PNG (3 tailles × 5 faces) + un skin + une entrée
  du catalogue serveur (`services/dice-theme-catalogue`). Verrous :
  `catalogue-consistency.test.ts` (ids serveur == renderers) et
  `packages/ui/src/dice/skins.test.ts` (chaque PNG existe).
- **Catalogue « base d'abord »** (`DiceTheme`, `dice-theme-repository`) : prix,
  vente, libellés, ordre ; le slug et les visuels restent un contrat de code.
  Le défaut reste gratuit et en service quoi qu'en dise la base.

Un id inconnu, non possédé ou `null` retombe sur le défaut à la LECTURE ;
seule l'écriture refuse. Changes OpenSpec `dice-themes` puis
`dice-theme-shop-and-crowns` (archivés le 2026-10-05) ; specs vivantes
`openspec/specs/dice-themes/` et `openspec/specs/crowns/`.

### Couronnes (Crowns) : UNE monnaie, celle du wallet Pro League

Pas de seconde monnaie : le solde est `ProWallet.crowns`, le journal
`ProTransaction`. Les routes coach du wallet sont gelées avec la Pro League,
d'où `GET /crowns/me` (flag `crowns`) ; l'admin ajuste par la route existante
`PATCH /admin/wallets/:id/balance`. Un achat de thème (`purchaseDiceTheme`)
écrit en UNE transaction : décrément CONDITIONNEL (`updateMany where crowns
>= prix` — jamais lire-puis-écrire, deux achats simultanés passeraient sous
zéro), ligne `UserDiceTheme` (unique coach × thème : P2002 = déjà possédé),
débit `SINK` réf. `dice-theme:<id>`, thème équipé. Pas d'achat pendant une
impersonation admin. Retiré de la vente ≠ retiré à l'acheteur.

Piège associé : l'atomicité ne vaut que si TOUS les écrivains la
respectent. `pro-wallet` (`credit`/`debit`/`creditInTx`/`debitInTx`) écrivait
`crowns: current ± amount` après une lecture — un ajustement admin concurrent
d'un achat aurait ressuscité les Crowns dépensées. Tout écrivain du solde
passe par `{ increment }` ou par le décrément conditionnel
(`where: { userId, crowns: { gte } }`, P2025 ⇒ `InsufficientFundsError`).

La raison d'un ajustement admin (`ADMIN_ADJUST`, réf. = raison) est VISIBLE du
coach dans son historique (`GET /crowns/me`) : la modale le rappelle.

Un coach SANS wallet est le cas silencieux : `getBalance` rend 0, le wallet
ne naît qu'au premier crédit, rien ne le signale. D'où l'admin
(`services/crowns-admin`, change `shop-and-crowns-admin`) : `/admin/wallets`
filtre « avec / sans wallet » et crée le manquant (unitaire idempotent, P2002
= déjà créé ; en masse par lots `createMany` SANS `skipDuplicates`, rejoué
ligne à ligne sur conflit), la fiche annonce `wallet.exists = false`.
`/admin/crowns` montre masse, flux par type (débit/crédit séparés : un même
type, `ADMIN_ADJUST`, fait les deux), journal global, et l'état du flag en
distinguant la ligne ABSENTE (seed jamais joué en prod) du flag éteint — la
cause réelle d'un « Bientôt disponible » qu'aucun override ne levait.

La page coach est une **Boutique** (`/me/shop`) : registre PUR de catégories
(`app/me/shop/categories.ts`, une entrée = id + page + flag), en-tête commun
(solde) et onglets ; les thèmes de dés sont `/me/shop/dice-themes`,
`/me/dice-themes` redirige. Le menu suit le registre, pas un flag en dur.

**Les Couronnes se GAGNENT en jouant** (change `crowns-earning`) : chaque côté
d'une feuille de match validée (ligue ET coupe) rapporte au propriétaire de
l'équipe, chaque succès du catalogue rapporte une fois, le bonus de bienvenue
(250) est versé une fois. C'est la PARTICIPATION qui paie, jamais la victoire —
donc une invalidation ne reprend rien et il n'y a aucune reversion à écrire.
Quatre règles qui ne se voient pas en lisant un seul fichier :

- **Rattrapage à la LECTURE**, pas crédit à la validation :
  `reconcileCrownsRewards` (`services/crowns-rewards`) tourne dans
  `GET /crowns/me` avant de servir le solde, en best-effort (le solde se sert
  toujours). Un seul chemin pour l'historique, les succès débloqués ailleurs et
  le présent, aucune dépendance vers le service de feuille de match, et le
  flag `crowns` de la route ferme tout. Débounce 60 s par coach en prod.
- **Registre `CrownsReward` à clé de source UNIQUE et GLOBALE** :
  `sheet:<sheetId>:home|away` (sans l'utilisateur — un côté ne paie qu'une
  fois, même si l'équipe change de propriétaire), `achievement:<userId>:<slug>`,
  `signup:<userId>`. Deux passages simultanés : le second lève P2002 et sa
  transaction (opération + lignes + incrément) est annulée en entier.
- **Une ligne à 0 n'est jamais retentée** : récompense plafonnée, ou bonus déjà
  perçu en Pro League (marqueur). Même posture que les refus définitifs du
  rattrapage des sorties.
- **Plafond par SAISON DE LIGUE** sur les seuls gains de feuilles (une coupe
  tient lieu de saison : `season:<id>` / `cup:<id>`), appliqué dans l'ordre de
  validation par le module PUR `crowns-rewards-rules` (barème, clés, plan,
  détail servi au journal). Un passage = UNE opération `REWARD` réf.
  `rewards:<uuid>`, détaillée à la lecture par le registre. Le bonus de la
  Pro League (`grantFirstTimeBonus`) refuse si le registre l'a déjà versé.

### Une visibilité par compétition, ligue OU coupe (`competition-access`)

La ligue avait sa résolution (`league-access`), la coupe AUCUNE : `GET /cup/:id`
et toutes ses lectures servaient une coupe privée à n'importe quel compte
connecté, les documents officiels répondaient 403. `services/competition-access`
pose la règle des coupes en calque de la ligue (publique, sinon commissaire,
admin, propriétaire d'une équipe inscrite, invité `pending` — à lui ou à une de
ses équipes) et sert les deux familles par `findVisibleCompetition(kind, id)`.
Côté route, `requireVisibleCup()` (`middleware/competitionVisibility`) se pose
après `authUser` sur toute lecture d'une coupe par id ; la garde de la feuille
de match couvre les rencontres de ligue ET de coupe. Toute nouvelle lecture
d'une coupe par id prend la garde — même règle « 404, jamais 403 » que la ligue.

Conséquence assumée : une équipe RETIRÉE d'une coupe privée (ligne
`CupParticipant` supprimée) ne la voit plus. Piège de test : une fixture de
coupe sans `isPublic` est vue PRIVÉE et déclenche les requêtes d'appartenance
(`cupParticipant.count`, `cupInvitation.count`) — mockées ou `isPublic: true`.

### Blog de compétition : membres actuels, contenu confiné à la compétition

`docs/competition-blog.md`. Trois règles qui ne se voient pas dans un seul
fichier :

- **Écrire ≠ lire.** Lire suit la visibilité de la compétition ; écrire,
  réagir, commenter est réservé aux MEMBRES ACTUELS (commissaire + équipe
  engagée dans l'édition courante, `buildViewerRoles` → `active`). Un ancien
  participant reste « à moi » (`competition-membership`) mais ne publie plus.
- **Le serveur confine le contenu**, pas l'éditeur : une image n'est gardée
  que sous le dossier de SA compétition, avec un nom généré
  (`isAllowedCompetitionImageUrl`) — sinon un blog public servirait les
  images d'un blog privé, ou un pixel espion.
- **Write-once pour ce qui ne doit arriver qu'une fois** : `publishedAt`,
  `seasonId`, `notifiedAt` (réclamé par `updateMany … where null`).

Piège de test rencontré : `beforeEach(() => fn.mockReset())` RENVOIE le mock,
que vitest exécute comme hook de nettoyage — un mock à rejet se déclenche alors
hors du test. Toujours un corps à accolades.

### Parser tolerant PG + sqlite pour JSON fields (Q.A.2)
Pour les champs `Json?` qui peuvent etre array natif (PG), string
JSON serialisee (sqlite mirror), null ou undefined :

```ts
export function parseStringArrayJson(raw: unknown): readonly string[] {
  if (Array.isArray(raw)) {
    return raw.filter((s): s is string => typeof s === "string");
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((s): s is string => typeof s === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}
```

### Composant section autonome avec `/auth/me` fetch interne (Q.B.2/Q.B.3)
Pour un composant de section (thread comments, predictions, etc.) qui
doit savoir si l'utilisateur est connecte sans propager `currentUserId`
depuis le parent :

```ts
useEffect(() => {
  apiRequest<MeResponse>("/auth/me")
    .then((m) => setCurrentUserId(m.user?.id ?? null))
    .catch(() => setCurrentUserId(null));
}, []);
```

Permet d'integrer le composant n'importe ou sans refactor parent.

### `vi.resetAllMocks` au lieu de `vi.clearAllMocks` (Q.D.1)
`clearAllMocks` clear seulement les calls/instances/results, **pas** la
queue `mockResolvedValueOnce`. Si les tests utilisent cette queue,
utiliser `resetAllMocks` qui vide aussi la queue. Sinon les valeurs
queue persistent entre tests et contaminent les fixtures suivantes.

```ts
beforeEach(() => {
  vi.resetAllMocks(); // vide aussi mockResolvedValueOnce queue
});
```

### `vi.mock` factory pour service avec class d'erreur typee (Q.D.1/Q.B.1)
Quand on mock un service qui exporte une class d'erreur (`MvpError`,
`SeasonFactoryError`, etc.), la class doit etre **dans la factory**
`vi.mock` — sinon "Cannot access X before initialization" :

```ts
vi.mock("../services/pro-mvp-vote", () => {
  class MvpError extends Error {
    constructor(public readonly code: string, message: string) {
      super(message);
      this.name = "MvpError";
    }
  }
  return { MvpError, submitVote: vi.fn() };
});
```

### `cloneGameState` drop-in pour `structuredClone(state)` (Sprint Perf)
Le clone deep par defaut etait `structuredClone(state) as GameState`,
correct mais cher (serialise tout l'arbre). `packages/game-engine/src/
core/clone-state.ts` fournit `cloneGameState(state)` : shallow spread
de la racine + deep clone selectif des sous-arbres mutables connus
(`players`, `dugouts.zones.*.players`, `matchStats`, `gameLog`, etc.).
Equivalent semantique a `structuredClone` mais ~9-11x plus rapide
(`clone-state.bench.test.ts`). Drop-in : `let next = cloneGameState(state);`.
Si tu ajoutes un champ mutable nested au `GameState`, il faut
l'inclure dans `cloneGameState` ET dans le test d'equivalence
`clone-state.test.ts`.

### WeakMap cache sur `players` array (Sprint Perf)
`packages/game-engine/src/core/state-cache.ts` indexe sur la
reference de `state.players` (stable tant que le state n'est pas
muté). Lazy : ne calcule qu'a la premiere requete. Utilise dans
`evaluator.ts` pour `findPlayerById`, `getActiveTeamPlayers`,
`getBallCarrier`. Les callers ne doivent **pas** muter les arrays
retournes (convention readonly non type-checked).

### Cache `evaluatePosition` per state (Sprint Perf)
WeakMap<GameState, { A?, B? }> cache uniquement le path SANS
`weightsOverride`. La raison : un override est un objet partiel
dont on ne peut pas hasher proprement. Le full driver sim-engine
qui passe des poids tactiques tombera sur le slow path. La majorite
des tests et de gameplay direct ne passe pas de weights -> hot cache.

## Pieges connus

### `createMany({ skipDuplicates })` n'existe pas sur SQLite

Le miroir de test (`TEST_SQLITE=1`) rejette l'option : `GET /achievements`
répondait 500 dès qu'un succès se débloquait, sans qu'aucune suite ne le
voie avant la spec e2e des pronostics. `unlockAchievements` passe désormais
par un `upsert` par clé composite (P2002 d'une course = « déjà fait »).
Reste à traiter le jour où on y touche : `services/pro-badges.ts` (Pro
League gelée).

### Un réglage au défaut DIFFÉRENT pour l'existant et le neuf : jamais de `@default`

Cas de `Cup.sheetEntryMode` (2026-10-08) : les coupes existantes restent en
saisie complète, une coupe NEUVE naît en saisie simplifiée. Un
`@default("simplified")` aurait l'air juste, mais sur Postgres `db push` ajoute
la colonne avec son `DEFAULT`, qui REMPLIT les lignes existantes : toutes les
coupes en cours basculeraient. Patron : colonne nullable sans `@default`,
`null` lu comme l'état historique par un parseur pur
(`parseSheetEntryMode`), et c'est la CRÉATION qui écrit la valeur des neuves
(`POST /cup` : `body.sheetEntryMode ?? "simplified"`). Même famille que
`playoffsPublished`, dont `startPlayoffs` écrit le `false`.

### Une compétence déjà possédée n'est refusée nulle part par défaut

`applyAdvancementChoice` concaténait un doublon dans le CSV `skills` (le
commentaire renvoyait la vérification « au caller », qui ne la faisait pas)
et le pool de l'éditeur proposait les compétences déjà apprises. Seul le
tirage `random-primary` les excluait. Garde en place : refus serveur
`skill-already-owned`, vérifié AVANT tout le reste de la branche compétence.

### `LocalMatch` n'est PAS « les matchs d'une équipe »

La fiche d'équipe (`GET /team/:id`) bâtissait ses statistiques sur les seuls
`LocalMatch` : une équipe ayant joué une saison de ligue entière affichait
« 0 match », et la validation d'une feuille n'y changeait rien (2026-10-17).
Un résultat de LIGUE ne se matérialise jamais en `LocalMatch` : il vit dans
les compteurs du `LeagueParticipant` (ceux du classement, forfaits compris).
Seule la COUPE matérialise sa rencontre en `LocalMatch` (`cupId` /
`cupPairingId`), et la saisie manuelle est fermée (`offline_match`).
`services/team-match-stats` (pur) fait la somme ligue + coupe + amical, servie
en `matchStats` ; `localMatchStats` reste pour la rétro-compat. Tout nouveau
bilan d'équipe en part — sa lecture vit dans `team-match-stats-loader`,
partagé par la fiche d'équipe et la page carrière. Hors périmètre : les
amicaux EN LIGNE (`Match` + `TeamSelection`, score dans le dernier `Turn`),
servis par la page carrière.

### Les compteurs de `TeamPlayer` ne sont PAS la carrière d'un joueur

Même famille, côté joueur (2026-10-17, carte joueur à « 0 match » après toute
une coupe). `matchesPlayed` / `totalTouchdowns` / `totalCasualties`… ignorent :

- la **coupe**, par construction : une feuille de coupe n'écrit RIEN sur les
  équipes (`CUP_SHEET_RULES`) ;
- les matchs de **ligue joués sans évènement** : la validation ne crédite un
  match qu'aux joueurs ayant une ligne de stats (ou JDM).

La carrière se DÉRIVE à la lecture et s'AJOUTE aux compteurs
(`services/player-career-stats`, pur ; `player-career-loader`, trois lectures
sans N+1) : rien à persister, rien à défaire à l'invalidation, l'historique
couvert sans backfill. Qui a joué = version du match figée
(`rosterSnapshotHome/Away`, qui porte désormais l'`id` de chaque joueur ;
repli numéro + nom + poste, unique, pour les snapshots antérieurs) + joueurs
cités par le journal (victimes comprises) + JDM ; un forfait n'est pas joué.
Côté ligue, l'écart se mesure contre les lignes du snapshot de validation
(`Match.offlineResultInput.playerStats`) — jamais contre une ré-application
de la règle, qui a pu changer depuis. Les gestes de coupe passent par
`sheetEventsToLocalMatchActions` + `cupActorGesture` : mêmes chiffres que les
classements individuels de la coupe.

Servie en `team.playerCareers` (fiche coach, fiche admin) et appliquée par la
page carrière, le roster de ligue, les moyennes par poste ; côté web,
`lib/player-career.resolvePlayerCareer` (repli sur les compteurs bruts).
**Tout nouvel écran de stats joueur en part.** `spp` reste le SOLDE de PSP
(une coupe n'en rapporte pas, une évolution en consomme).

Corollaires de la même vague :

- **un lecteur d'évènements de feuille filtre `status: "validated"`** —
  classements individuels, colonnes étendues du classement (P, Agr, SP,
  Exclu), agressions du roster de ligue comptaient brouillons et feuilles
  invalidées, que le classement et les PSP ignorent ;
- les **succès** (« Jouer / Gagner N matchs »…) comptent la ligue et la coupe
  des équipes du coach (`achievement-competition-stats`) ; un match en ligne
  déjà reporté au classement (`leagueScoredAt`) n'est compté qu'une fois ;
- les **compteurs du coach** (`/auth/me` → `_count.cupMatchesPlayed`) : le
  `LocalMatch` d'une coupe est créé au nom du commissaire, le coach n'en
  voyait aucun.

### `nextLevelSpp(spp)` est **strictement** > spp (K)
La fonction retourne le premier seuil **au-dessus** de `spp`. Donc
`spp >= nextLevelSpp(spp)` est **toujours faux**. Ne **jamais** s'en
servir pour detecter "ready to level-up" — utiliser plutot le flag
brut server-side `levelForSpp(spp) > rawDbLevel`.

### Replay payload est `Buffer` compresse
`replay.payload` est un `Buffer` ; il faut `await decompressEvents(buf)`
(`@bb/sim-engine`) avant de lire les events. Toujours catcher
l'erreur car les replays anciens peuvent avoir un format different.

### Forme JSON sqlite vs postgres
Les colonnes `form`, `skills`, `meta` peuvent etre `string` (sqlite
mirror) ou array/object natif (PG). Parser tolerant obligatoire :

```ts
function parseSkills(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((s) => typeof s === "string");
  if (typeof raw === "string") {
    try { return JSON.parse(raw); } catch { return []; }
  }
  return [];
}
```

### Retirer un feature flag : le code d'abord, la ligne en base ensuite

Un flag qui ne gate plus rien (feature ouverte a tous) se retire du CODE
(constante, entree `KNOWN_FLAGS`, miroir web `featureFlagKeys.ts`, gates,
seeds) — mais sa ligne `FeatureFlag` reste en base (`db push`, aucun
backfill). `listAll` expose donc `knownInCode` (cle absente de
`KNOWN_FLAGS`) et `/admin/feature-flags` affiche « ⚠️ Absent du code » +
un bandeau : c'est l'admin qui supprime la ligne. Precedent : `league`
(2026-09-24).

### CI E2E API force-enable les flags
Le workflow `.github/workflows/e2e.yml` exporte
`FEATURE_FLAGS_FORCE_ENABLED: true`. Toujours penser a cette contrainte
quand on introduit un nouveau flag — soit le flag est coherent avec
un comportement on/on, soit c'est un kill-switch (cf. pattern dedie
ci-dessus) et doit etre liste dans `KILL_SWITCH_FLAGS`.

### Un `|| echo` sur une step de test AVALE tous les echecs

Piege le plus couteux de la vague d'aout 2026 (#1000) : la step « Unit tests »
de `ci.yml` se terminait par `|| echo "..."`, cense tolerer les workspaces e2e
qui n'ont pas leur infra sur le runner. En pratique il noyait le code de sortie
de **toutes** les suites — `@bb/tests` et `@bb/tests-integration` ont derive au
rouge pendant des semaines sans qu'aucune CI ne le signale (27 tests casses au
moment de la decouverte).

Regle : on **exclut par filtre** ce qui ne doit pas tourner, on n'avale jamais
le code de sortie de la commande entiere.

```yaml
# NON — masque aussi les vrais echecs des suites qu'on voulait garder
run: pnpm -w test || echo "certaines suites ne tournent pas ici"

# OUI — les suites restantes gatent la CI
# `--` transmet les filtres a TURBO (le script racine est `turbo run test`)
run: pnpm -w test -- --filter='!@bb/tests-e2e-api' --filter='!@bb/tests-e2e-ui'
```

Le meme defaut subsiste ailleurs, non corrige a ce jour — le jour ou on y
touche, c'est un filtre, pas un fallback :

| Ou | Ligne |
|---|---|
| `ci.yml` step Typecheck | `pnpm -w run typecheck \|\| echo "No explicit typecheck scripts..."` |
| `@bb/server`, `@bb/web`, `@bb/ui` | `"lint": "eslint . \|\| true"` |
| `@bb/mobile` | pas de script `lint` du tout |

### Un merge fait par le GITHUB_TOKEN n'emet pas d'event `push`
`auto-merge.yml` merge les PR avec `secrets.GITHUB_TOKEN`. GitHub
**n'emet volontairement aucun event** (`push`, `pull_request`…) pour les
commits crees par ce token, pour eviter les boucles de workflows. Effet
de bord observe (PR #933 → #935, juillet 2026) : `deploy.yml`, `e2e.yml`
et `semantic-release.yml`, tous declenches sur `push: branches: [main]`,
n'ont plus tourne sur les PR auto-mergees — deploy prod a du etre lance
a la main et aucune release n'est sortie.

Contournement en place : `auto-merge.yml` relance explicitement les
workflows aval via `github.rest.actions.createWorkflowDispatch({ ref:
'main' })` apres un merge reussi. `workflow_dispatch` et
`repository_dispatch` sont les **seuls** events que le GITHUB_TOKEN a le
droit de creer. Necessite `permissions: actions: write`.

Consequence : tout nouveau workflow declenche par `push` sur main doit
etre ajoute a `DOWNSTREAM_WORKFLOWS` dans `auto-merge.yml` **et** exposer
un trigger `workflow_dispatch`, sinon il ne tournera jamais sur les PR
auto-mergees.

### Images de prod : node lancé DIRECTEMENT, jamais par `pnpm run`

`pnpm --filter … run` / `pnpm exec` et la CLI `tsx` restent parents INACTIFS
du vrai processus toute la vie du conteneur : ~48 Mo de mémoire anonyme côté
server, ~50 Mo côté web (mesuré sur les images de prod, 2026-10-16), que le
noyau pousse en swap (alerte `HostSwapSaturated` du serveur OVH). Les CMD font
`cd apps/<app> && exec node …` (loader `--import tsx` côté server ; le `cd`
garde le cwd que lisent dotenv et les `process.cwd()` du web) et le compose de
prod pose `init: true` (sinon node en PID 1 ignore SIGTERM). Garde :
`apps/server/src/prod-runtime-command.test.ts`.

### Pas de `next/font/google` : un build ne dépend pas du réseau

`next/font/google` télécharge les polices PENDANT `next build`. Le
2026-10-29, une URL de fichier inattendue renvoyée par Google au runner a
fait planter le loader (`Cannot read properties of null (reading '1')`) et
bloqué le deploy, alors que la CI de la PR venait de construire le même
code. Les polices vivent dans `apps/web/app/fonts/` (sous-ensemble latin,
`next/font/local`, procédure de mise à jour dans le README du dossier).
Garde : `app/fonts/self-hosted-fonts.test.ts`.

### supertest n'est pas dans les deps
Pour tester un Express handler en isolation, utiliser
`http.createServer(express())` + `http.request` natif au lieu de
`supertest`. Pattern dans `apps/server/src/routes/auth-register.test.ts`.

### jsdom n'expose pas `document.execCommand`
Pour tester le fallback clipboard, injecter manuellement la methode :

```ts
Object.defineProperty(document, "execCommand", {
  configurable: true,
  writable: true,
  value: vi.fn().mockReturnValue(true),
});
```

### URLSearchParams encode spaces as `+`
Quand on teste un URL genere par `URLSearchParams`, decoder le `+` en
espace avant le `decodeURIComponent` :

```ts
const decoded = decodeURIComponent(link.href.replace(/\+/g, " "));
```

## Workflow git

### Consignes permanentes d'une vague de corrections

Posées le 2026-09-09, à appliquer SYSTÉMATIQUEMENT dès qu'une demande
porte une liste de points à corriger, sans qu'il faille les redemander :

1. **Une seule branche pour l'ensemble**, en **commits atomiques** — un
   commit par point, qui se relit et se `revert` seul.
2. **Des tests couvrant CHAQUE point.** Un point sans test n'est pas
   livré. La logique de sélection/dérivation part dans un module pur
   testable sans Prisma ni DOM (cf. `next-matches`,
   `league-sheet-frozen-skills`).
3. **Pousser la branche et ouvrir la PR** une fois la vague complète.
4. **Surveiller et corriger la CI ET les conflits de merge** jusqu'au
   vert (cf. « Webhooks PR » ci-dessous : on attend les events, on ne
   `sleep` pas).

### Branches
- Branche par lot : `claude/<scope>-<short-desc>`. Ex :
  `claude/lot-k-applier-audit`, `claude/lot-l-player-match-history`.
- **Toujours** depuis main : `git checkout main && git pull && git
  checkout -b ...`.
- Commit message convention : `feat(scope): description` /
  `fix(scope): description`. Detail en body. Pas de signature
  Claude/Anthropic en footer (desactive globalement).

### PR paralleles depuis main
Plusieurs PR independantes peuvent partir de main et merger en ordre
arbitraire. Conflits possibles sur composants partages (ex: Lot H
modifie la signature de `RosterTable`, Lot G aussi) — rebase trivial.

Quand le risque de conflit est gros : sequencer.

### Webhooks PR
- `subscribe_pr_activity` apres `create_pull_request` ⇒ on recoit les
  events merge / CI / review en webhook.
- **Ne pas poller** avec `sleep` — attendre les webhooks.

## Spec-driven & journal de decisions (OpenSpec)

OpenSpec est en place (`openspec/`, skills `openspec-*`, commandes
`/opsx:*` + `/ideas`). Il sert de **journal de decisions versionne** :
chaque change capture le *quoi/pourquoi* et le *comment* **avant** le
code. C'est notre substitut d'ADR — pas de dossier `docs/decisions/`
separe, la decision vit dans le change.

### Chaine de travail

```
/ideas              → backlog d'idees priorisees (ancre dans le repo)
/opsx:explore "X"   → reflexion, clarification des exigences
/opsx:propose "X"   → genere proposal.md + design.md + specs/ + tasks.md
/opsx:apply         → implementation des taches
/opsx:sync          → delta-specs → specs/ principales
/opsx:archive       → change termine → openspec/changes/archive/
```

### Regles

- **Tout change non-trivial passe par un proposal OpenSpec.** Le
  `proposal.md` documente la decision (quoi + pourquoi), le `design.md`
  les alternatives et tradeoffs. C'est ca, le "pourquoi" versionne.
- **Les artefacts OpenSpec sont commits avec la PR** qui les realise.
  Branche et commit suivent les memes conventions que la section
  "Workflow git" ci-dessus.
- **Idees** : capturees via `/ideas` puis, si retenues sans suite
  immediate, ajoutees a `docs/roadmap/backlog/future-ideas.md`.
- **Apres merge** : `/opsx:sync` **puis** `/opsx:archive`. Le sync verse la
  delta-spec dans `openspec/specs/<capability>/spec.md` (`## ADDED
  Requirements` → `## Requirements`, description → `## Purpose`) ; l'archive
  deplace le change dans `openspec/changes/archive/YYYY-MM-DD-<nom>/`. Le
  recit de session reste dans `docs/roadmap/sessions/` comme avant.
- **Ne PAS enterrer les suites en archivant.** Les taches d'un change
  marquees « hors perimetre » / « hors lot » / « suites possibles » partent
  avec lui dans l'archive. Elles se remontent dans
  [`docs/roadmap/backlog/openspec-suites.md`](./docs/roadmap/backlog/openspec-suites.md)
  — distinct de `future-ideas.md`, qui porte une gate de reactivation liee
  aux KPI Pro League et ne s'applique PAS a ces suites.
- Les fixes triviaux (typo, bump deps) n'ont pas besoin d'un change.

## Tests

### Coverage cible
- 80% min globalement, enforce dans common rules.
- Tests unitaires + integration + E2E (Playwright) selon le scope.

### Mock pattern Prisma
```ts
vi.mock("../prisma", () => ({
  prisma: {
    proTeamRoster: { findUnique: vi.fn(), groupBy: vi.fn() },
  },
}));
```

Le mock doit declarer **toutes** les methodes utilisees, sinon
`TypeError: Cannot read properties of undefined`.

### Mock services purs reutilises
Si un service A re-utilise B (ex: Lot L reutilise `attributeSpp` de
`pro-roster-spp`), mock le module B pour eviter de tester deux fois
les regles :

```ts
vi.mock("./pro-roster-spp", () => ({
  attributeSpp: vi.fn(),
}));
```

## Compendium des regles BB (docs .md <-> web .json)

Les regles Blood Bowl 2025 (saison 3) existent en DEUX representations
au role DIFFERENT, a garder coherentes **dans le meme commit** :

- **Reference fidele (NON publiee)** : `docs/regles-bb-2025/*.md` =
  transcription mot a mot des photos du livre (une page = un fichier +
  `README.md`). Sert de source d'exactitude. ATTENTION juridique : c'est une
  reproduction litterale (PI Games Workshop) — a NE PAS exposer telle quelle
  sur le site public ; la garder comme reference interne.
- **Contenu publie (REECRIT)** : `apps/web/app/compendium/data/rules-bb-2025.json`
  = resumes REFORMULES avec nos propres mots (anti-contrefacon), fluff/lore
  et exemples nominatifs SUPPRIMES, donnees factuelles conservees (des, seuils,
  couts, caracteristiques). Objet `Compendium` = `meta` + `chapters[]`
  (`slug`, `title`, `summary`, `sourcePages[]`, `blocks[]` typés —
  heading/paragraph/list/table/callout ; PAS de callout "info"/"example" sur
  le contenu publie). Importe statiquement par `apps/web/app/compendium/`
  (index + `[slug]`, SSG `generateStaticParams`, ISR 3600s). Pas de DB.
  Disclaimer de non-affiliation rendu dans `layout.tsx`.

- **Regles cablees dans le moteur (3e representation)** : quand une regle
  transcrite est aussi implementee, le code est la 3e representation a
  garder alignee. Cas connu : la table 2D6 de coup d'envoi vit dans
  `packages/game-engine/src/mechanics/kickoff-events.ts`
  (`KICKOFF_EVENTS`), qui alimente le moteur ET la liste deroulante de
  saisie des feuilles de match de ligue
  (`apps/web/app/leagues/pairings/[id]/sheet`). Le garde-fou est
  `apps/web/app/compendium/kickoff-table-consistency.test.ts` (les 11
  `nameFr` du moteur == les 11 lignes publiees).

**Regle** : le `.json` ne recopie PAS les phrases du `.md` (sinon le risque
PI revient). Toute evolution d'une regle (correction, nouvelle edition,
ajout/retrait de chapitre) se repercute sur le `.md` (transcription) ET sur
le `.json` (version reformulee) ET sur le code du moteur s'il implemente la
regle, en gardant la MEME structure (chapitres, `sourcePages`) et le meme
SENS — mais des formulations distinctes. Bumper `meta.version`. Apres
edition du `.json`, `pnpm --filter web typecheck` +
`pnpm --filter web vitest run app/compendium` doivent passer.

> Piege verifie (aout 2026) : le compendium publie peut etre juste alors
> que le moteur sert encore la table de l'edition precedente. Les
> identifiants d'evenement etant persistes dans les feuilles de match
> (`LeagueMatchEvent.meta.kickoffEvent`), tout renommage doit passer par
> `LEGACY_KICKOFF_EVENT_IDS` pour que l'historique reste lisible.

## Historique sessions

- **2026-05-10** : Pro League UI polish, 12 lots/PRs (#728-#742). Voir
  [`docs/roadmap/sessions/2026-05-10-pro-league-ui-polish.md`](./docs/roadmap/sessions/2026-05-10-pro-league-ui-polish.md).
- **2026-05-11** : Sprint O — Bug fixes engine + deblocage acquisition,
  7 lots/PRs (#745-#751) + docs sprints O/P/Q/R (#744). Audit 7 agents
  → fixes regen/apothecary BB order, onboarding modal, daily bonus,
  badge toast, OG image, share buttons, match report banner. Voir
  [`docs/roadmap/sessions/2026-05-11-sprint-O.md`](./docs/roadmap/sessions/2026-05-11-sprint-O.md).
- **2026-05-12** : Sprint Q (Differenciation fan), 12 PRs (#772-#784).
  Q.A complete (career page + rivalries + Gazette narrative),
  Q.B complete (vote MVP + commentaires + fan predictions), Q.D
  complete (mini-leagues prediction + Survivor). Q.C (clips MP4)
  differe. 8 nouveaux modeles Prisma. Voir
  [`docs/roadmap/sessions/2026-05-12-sprint-Q.md`](./docs/roadmap/sessions/2026-05-12-sprint-Q.md).
- **2026-05 (post-Q)** : **NFL Fantasy** — nouvel axe MPG-like sur stats
  NFL reelles skinnees BB (axe additionnel, pas un remplacement). Package
  pur `@bb/nfl-mapper` (team→race, poste→BB, stats→SPP, pseudonymize),
  ingestion nflverse + ESPN, league CRUD + roster/lineup + scoring +
  mercato, orchestrateur cron 5min, admin data explorer, frontend
  `/nfl-fantasy/*` + console `/admin/nfl-fantasy/*`, Gazette LLM par
  matchup (Haiku), backfill saisons 2023+2024, bootstrap prod. ~14
  modeles Prisma `Nfl*`. Doc vivante :
  [`docs/nfl-fantasy/README.md`](./docs/nfl-fantasy/README.md).
- **2026-06-06** : Gestion des Ligues (audit "Liste de course Nuffle
  Arena"), 3 PRs (#886-#888). Lots A/B/C/D/E/F (invitations, withdraw
  guard, multi-poules + scheduler, override PO, points bonus, saisie
  manuelle), G/H (feuille de match v2 : events + summarizer pur +
  validation branchee offline + alerte commissaire), I/J (edition
  ex-post commissaire + classements joueurs), polish (auto-tresorerie,
  panneaux pre/post-match, fenetre d'invalidation). 5 migrations. Gating
  par un flag UNIQUE `league` (les 7 sous-flags `league_*` ont ete
  fusionnes le 2026-06-30 — voir memoire `nuffle-arena ligue = flag
  unique`; flag lui-meme RETIRE du code le 2026-09-24, la ligue
  etant ouverte a tous). Voir
  [`docs/roadmap/sessions/2026-06-06-league-management.md`](./docs/roadmap/sessions/2026-06-06-league-management.md)
  + guide rollout
  [`docs/roadmap/league-feature-flags-rollout.md`](./docs/roadmap/league-feature-flags-rollout.md).
- **2026-06-08** : Ligues — modeles `LeaguePool` + `LeagueMatch` avec
  config de points bonus + fonctionnalite "participant de test" (v1.172-
  1.173).
- **2026-08-17→09-01** : **Vague « gestion d'equipe & feuille de match »**
  (#938-#1006). 69 PR, 859 fichiers, ~123 500 lignes, 197 nouveaux fichiers
  de test, 6 modeles Prisma (`TournamentRuleset`, `Inducement`,
  `AdvancementCost`, `CharacteristicValue`, `RulesetConfig`,
  `TeamAuditEvent`). Quatre chantiers : **feuille de match conforme au
  livre** (sequence de fin de match p.68, gel a l'ouverture, journaliers
  panachables, PSP de reception, invalidation d'un match de play-off,
  catalogue d'embauche) ; **valeur d'equipe** (separation or/valeur, Fans
  Devoues hors VE/VEA, « Trois-quarts a vil prix » en VEA, surcout des
  competences d'Elite) ; **referentiels « base d'abord »** (audit + lots 1→6) ;
  **journal d'equipe** (`TeamAuditEvent`). Plus la correction de la CI qui
  **avalait les echecs de test** depuis des semaines (#1000, 27 tests
  repares). Recit complet :
  [`docs/roadmap/sessions/2026-09-02-vague-gestion-equipe-et-feuille-de-match.md`](./docs/roadmap/sessions/2026-09-02-vague-gestion-equipe-et-feuille-de-match.md).
  Les regles et pieges qui en sortent sont consignes dans les sections
  « Conventions code » et « Pieges connus » ci-dessus.
- **2026-08-27** : Audit « statique vs base » + **lot 6** (modele de donnees
  « base d'abord ») : `Inducement`, `AdvancementCost`/`CharacteristicValue`/
  `RulesetConfig`, colonnes `pairWithSlug`/`maxBigGuys`/`displayNameEn`,
  categorie `StarPlayerRule`, `TeamSpecialRule`/`RegionalLeague` branchees,
  `ALLOWED_TEAMS` → `Roster`, budget par defaut `Roster.budget`. Voir
  [`docs/audit-statique-vs-bdd-2026-08-27.md`](./docs/audit-statique-vs-bdd-2026-08-27.md)
  et [`docs/lot6-modele-de-donnees-2026-08-27.md`](./docs/lot6-modele-de-donnees-2026-08-27.md).
- **2026-09-10** : **Poules et play-offs de coupe** — suite directe du change
  ci-dessous. `CupPool` + appariement par groupe (rondes communes, plusieurs
  exempts) et classement par poule projeté ; bracket d'élimination directe sur
  un moteur PARTAGÉ avec la ligue (`services/bracket-seeding`, extrait de
  `league-playoffs`), création paresseuse à placeholder `home === away`,
  publication différée gatant les DEUX lectures (bracket + calendrier). Au
  passage, `typecheck` gate enfin la CI (le `|| echo` avalait 8 erreurs). Change
  OpenSpec `cup-pools-and-playoffs`, doc
  [`docs/cup-pools-and-playoffs.md`](./docs/cup-pools-and-playoffs.md), récit
  [`docs/roadmap/sessions/2026-09-10-cup-pools-and-playoffs.md`](./docs/roadmap/sessions/2026-09-10-cup-pools-and-playoffs.md).
- **2026-09-10** : **Les coupes se gèrent comme les ligues** — feuille de
  match commune (`LeagueMatchSheet` polymorphe ligue XOR coupe, jeu de règles
  par compétition : une coupe n'écrit ni PSP, ni blessure, ni or, ni
  évolution, et rejoue le roster d'inscription), résultat matérialisé en
  `LocalMatch` pour que le classement dérivé ne bouge pas, trois systèmes
  d'appariement (tirage au sort rejouable, suisse, saisie manuelle), critères
  de classement configurables et édition d'une coupe. Change OpenSpec
  `cups-managed-like-leagues`, docs
  [`docs/cup-match-sheet.md`](./docs/cup-match-sheet.md) et
  [`docs/cup-swiss-rounds.md`](./docs/cup-swiss-rounds.md), récit
  [`docs/roadmap/sessions/2026-09-10-cups-managed-like-leagues.md`](./docs/roadmap/sessions/2026-09-10-cups-managed-like-leagues.md).
- **2026-09-11** : **Une sortie est une élimination qui rapporte des PSP** —
  définition unique `eliminationEarnsSpp` (blocage ; Innovateur Violent ; Vol
  Fatal ; Prière 13 « Frénésie d'Agression », désormais câblée), compteurs
  d'équipe et cogneurs de saison alignés, options de summarizer construites
  en un seul module, resynchronisation des feuilles déjà validées
  (`db:resync-sheet-casualties`). Change OpenSpec
  `casualties-are-spp-eliminations`, récit
  [`docs/roadmap/sessions/2026-09-11-casualties-are-spp-eliminations.md`](./docs/roadmap/sessions/2026-09-11-casualties-are-spp-eliminations.md).
- **2026-09-11** : **Maîtres de la Non-vie — Relever le Mort** (retour
  testeur Discord) : troisième famille de joueurs synthétiques de la feuille
  (`raised-<side>-1`), choix stocké / joueur dérivé, achat `raised_dead`
  gratuit à valeur pleine, bandeau web + pickers + évolutions, fixtures e2e
  `undead`. Change OpenSpec `raise-the-dead-masters-of-undeath`.
- **2026-09-12** : **Contagieux (Nurgle) — seconde source de joueur relevé** :
  même joueur synthétique, autre déclencheur (blocage mortel d'un porteur du
  Trait, exclusions Gros Bras / Décomposition / Régénération / Minus), autre
  prix (embauche au prix du poste, comme un journalier) ; source redérivée,
  aucune colonne nouvelle ; vocabulaire ☣️ Contaminé côté web ; fixtures e2e
  `nurgle`. Change OpenSpec `contagious-plague-ridden`.
- **2026-09-16** : **Le rattrapage rejoint les compteurs persistés, Haine (X)
  se choisit** — la règle des sorties était bonne depuis #1024, mais les
  compteurs écrits à la validation (Sor+/Sor-, bonus, `totalCasualties`, PSP)
  ne bougeaient pas : le rattrapage existait sans déclencheur autre qu'un
  script jamais lancé. Il est désormais joué à la lecture du classement, sur
  une fenêtre VERSIONNÉE (`casualtyRuleVersion`). Plus : le « sac de frappe »
  exige une blessure consignée, et le mot-clé de Haine (X) se choisit parmi
  ceux de l'adversaire (choix stocké, candidat dérivé). Change OpenSpec
  `casualty-count-and-hate-keyword-choice`, récit
  [`docs/roadmap/sessions/2026-09-16-casualty-heal-and-hate-keyword-choice.md`](./docs/roadmap/sessions/2026-09-16-casualty-heal-and-hate-keyword-choice.md).
- **2026-09-17** : **L'ordre de classement d'une ligue se corrige et se
  choisit** — le tri ignorait deux colonnes pourtant affichées (points bonus,
  forfaits) ; nouveau défaut « points → bonus → forfaits → diff TD → diff
  sorties », comparateur extrait dans un module PUR
  (`services/league-standings-order`), éditeur ordonné à la création et à
  l'édition d'une ligue, route admin `PATCH /admin/leagues/:id/standings-order`
  ouverte même après le verrou d'édition, et ordre appliqué affiché sous le
  classement. Éditeur de départages mutualisé avec les coupes. Change OpenSpec
  `league-standings-order`.
- **2026-09-18** : suite du même change — le commissaire n'avait AUCUN accès à
  ses réglages sur une ligue lancée (bouton masqué, écran d'édition qui
  redirigeait). `PATCH /leagues/:id/standings-order` lui est ouvert (comme à
  un admin), la fiche garde son bouton « ⚙️ Réglages » et l'écran sert un
  panneau RÉDUIT au lieu de rediriger.
- **2026-09-19** : **L'invalidation d'une feuille n'est plus bloquée par un
  journalier ou un mort relevé recruté** (retour testeur Discord : « Reversion
  impossible: purchase-consumed » sur le Zombie relevé de Gones Kass'Krânes).
  Le garde-fou compare désormais à l'état à la création (trace
  `createdPlayers`, redérivée des achats du snapshot pour les feuilles
  antérieures), module pur `league-offline-purchase-baseline`, e2e
  invalidation + re-validation. Change OpenSpec
  `invalidate-sheet-after-sheet-player-hire`.
- **2026-09-11** : **Ligue privée = invisible** — `isPublic = false` tranché
  au sens fort : helper unique `services/league-access`, 404 (jamais 403) sur
  toutes les lectures d'une ligue par id, `optionalAuthUser` sur les lectures
  ouvertes, calendrier thématique et documents officiels alignés, indice sur
  le formulaire. Change OpenSpec `private-league-visibility`.
- **2026-09-08** : Ronde suisse des coupes, clôture manuelle de saison,
  date prévisionnelle des rencontres, journées repensées (`MatchCard`
  partagé), poule du coach en premier. Change OpenSpec
  `swiss-cups-and-matchday-calendar`, doc
  [`docs/cup-swiss-rounds.md`](./docs/cup-swiss-rounds.md).
- **2026-09-07** : Notifications internes + cycle de vie des competitions
  (change OpenSpec `notifications-and-competition-lifecycle`) : modele
  `Notification`, service/routes `/notifications`, cloche + compteur de non
  lus dans le menu, page `/me/notifications` (lecture a la consultation),
  archivage/suppression d'une ligue ou d'une coupe par son commissaire avec
  notification des inscrits. Doc :
  [`docs/notifications-in-app.md`](./docs/notifications-in-app.md).
- **2026-06-13→15** : Vague acquisition/retention web (#890-#897).
  Refonte home Nuffle dans l'esprit BB + accueil personnalise (coach
  connecte vs marketing deconnecte) + SEO competences + stats live +
  partage roster ; comparateur de rosters + pages de comparaison SSR +
  tier-list (#893) ; notifications de re-engagement (Web Push persistant
  + digest e-mail hebdo, #894) ; assistant onboarding "Cree ton equipe
  en 60 secondes" (#895) ; OpenSpec workflow skills + commands (#897).
- **2026-09-27** : **Exports PDF imprimables des ligues et des coupes** —
  module pur `apps/web/app/lib/competition-pdf` (gabarits jsPDF chargés au
  clic + adaptateurs API → modèles de vue) : prochaine journée à cases de
  score, classement par poule, tops, calendrier, bracket de play-offs,
  statistiques, et feuille de rencontre papier de 5 pages alignée sur la
  feuille de match du site (codes d'évènements, tables du moteur, séquence
  p.68, sections gouvernées par `competitionRules`). Mêmes gabarits pour
  ligue et coupe. Le bracket de ligue sert désormais le score de la feuille,
  la feuille son placement (journée, saison, date). En recette derrière le
  flag `competition_pdf_exports` (OFF, bypass admin, override par compte ;
  `useFeatureFlagOrOff` = gate fermé hors provider). Change OpenSpec
  `competition-pdf-exports`.
- **2026-09-27** : **Exploration « pronostics de ligue »** (`/opsx:explore`,
  aucun code). Reprend la session « Paris sur matchs de ligue » du 2026-09-11,
  restée bloquée sur six décisions et dont la branche a disparu sans rien
  consigner. À savoir avant d'y toucher : tout ce qui touche aux pronostics
  et aux Crowns vit dans la Pro League, **gelée** depuis le 2026-06-01 (le
  wallet est monté sous `/pro-league/**`, donc 404 en prod), et aucun puits
  de Crowns n'existe hors Pro League. Retenu : pick'em à points (pas de
  cotes, pas de mise ; nul juste = victoire juste = 3 pts, +2 au score
  exact), portée par ligue `off | members | open` composée avec
  `isLeagueVisibleTo`, un coach RETIRÉ n'est plus membre. Clôture PERSISTÉE
  au premier signal (`LeaguePairing.predictionsClosedAt` write-once : 1er
  évènement, 1re soumission, clôture manuelle) + `scheduledAt` relu à chaque
  lecture — PAS dérivée de la feuille, que `removeEvent` / `unsubmitByCoach`
  rouvriraient. Classement dérivé (jamais de compteur) en DEUX onglets,
  Coachs (équipe active, N-1 rencontres) / Tribunes (N), groupe relu à
  l'affichage, Oracle au meilleur coach. RIEN des pronostics des autres
  avant la clôture (ni répartition, ni noms, ni nombre) : c'est le SERVEUR
  qui ne les envoie pas, pas l'écran qui les masque. Points d'abord, Crowns
  seulement avec des puits (conversion rétroactive possible). Voir
  [`docs/roadmap/explorations/2026-09-27-pronostics-de-ligue.md`](./docs/roadmap/explorations/2026-09-27-pronostics-de-ligue.md).
  Puis **implémentation** dans la foulée (#1034, change OpenSpec
  `league-match-predictions`, synchronisé dans
  `openspec/specs/league-predictions/` puis archivé) : modèle `CompetitionPrediction` + trois
  colonnes nullables, règles pures, service et routes, clôture posée par la
  feuille, règlement dans l'entonnoir, Oracle au palmarès, cinq succès, bilan
  de journée (résultat, forfait, clôture de saison), réglage de portée
  (formulaire + panneau verrouillé), panneau de la fiche, page de saison,
  spec e2e ; au passage, `unlockAchievements` rendu portable SQLite. Récit
  [`docs/roadmap/sessions/2026-09-27-league-predictions.md`](./docs/roadmap/sessions/2026-09-27-league-predictions.md).
- **2026-10-05** : **Dés originaux partout, 36 thèmes, boutique en Couronnes**
  — les PNG du commit `32b1b11` (dé original or & charbon, pack 5 thèmes, 31
  équipes) remplacent les dés SVG / anciens PNG sur tout le site et dans tous
  les simulateurs (home, D8, feuille, match en ligne : choix de blocage,
  journal, popup de résultat, dé animé Pixi). Registre de rendu unique
  `@bb/ui/dice`, catalogue « base d'abord » (`DiceTheme`), acquisitions
  `UserDiceTheme`, achat atomique sur le wallet existant, `GET /crowns/me`,
  boutique `/me/dice-themes`, admin `/admin/dice-themes` +
  `/admin/coach-cosmetics`. Flags `dice_themes` + `crowns` (OFF). Change
  OpenSpec `dice-theme-shop-and-crowns`.
- **2026-10-05** : **Boutique, admin des Couronnes et des wallets** — page
  coach « Thèmes de dés » devenue la première catégorie d'une Boutique
  (`/me/shop`, registre de catégories, redirection de l'ancienne adresse) ;
  `/admin/wallets` (coachs avec / sans wallet, création unitaire et en masse)
  et `/admin/crowns` (état du flag dont « ligne absente », masse, flux, top,
  journal global). Change OpenSpec `shop-and-crowns-admin`.
- **2026-10-05** : **Exploration « Pro League : un match intégral, un coach
  qui évolue, un replay rejouable sur plateau »** (`/opsx:explore`, aucun
  code). Mesuré sur 0.26.0, full driver, rosters de 13 joueurs : 0,5 TD/match,
  **85 % des blocages jamais résolus** (l'IA n'émet pas `BLOCK_CHOOSE`),
  **aucun joueur à terre ne se relève** pendant un drive (moteur entier, donc
  aussi l'entraînement contre l'IA), mi-temps vide après un TD (pas de remise
  en jeu headless hors mi-temps), 3,9 joueurs activés par tour, replay de
  1,3-1,8 Mo par match (snapshots + `gameLog` cumulé) là où un journal
  « état initial + coups + dés » pèse 4 Ko. Sans `roster`, le full driver
  joue à 2 contre 2 (`setup()`) — c'est ce que mesurent `sim:perf` et
  `sim:compare`. Architecture retenue : coach (plan de drive collant) →
  planificateur d'activations (probabilités, relances, rôles, personnalités)
  → choix → moteur avec RNG forké par coup ; profil tactique PERSISTÉ
  (`ProCoach`) et adaptation bornée, expliquée, rappelée vers l'ancre raciale,
  figée dans chaque replay. Cinq lots : match complet → journal rejouable →
  cerveau du coach → évolution → exploitation. Voir
  [`docs/roadmap/explorations/2026-10-05-pro-league-match-integral.md`](./docs/roadmap/explorations/2026-10-05-pro-league-match-integral.md).
- **2026-10-05** : **Pro League lot 1 « un match complet »** (change
  OpenSpec `pro-league-full-match`, archivé le 2026-10-06, `ENGINE_VER` 0.27.0). Moteur : coup
  `STAND_UP` (Prone = `stunned` sans `state: 'stunned'`, sonné retourné face
  visible en fin de tour de son équipe, aucun champ nouveau) ; un `pending*`
  FERME la liste des coups légaux et `applyMove` refuse le reste (END_TURN =
  secours journalisé) ; six choix scorés par l'évaluateur ; activation
  CONTIGUË (seuls les coups du joueur à l'activation ouverte sont légaux,
  `END_PLAYER_TURN` = −0,5 > END_TURN, coût d'une case 1,25, coût attendu du
  GFI) ; « Charge » restreinte aux joueurs désignés. Sim-engine : remise en
  jeu headless après CHAQUE TD (`executeHeadlessDrive`), `kickingTeam` posé,
  évènements de coup d'envoi interactifs résolus par l'IA, garde « coup
  refusé » (deux boucles infinies trouvées : BLITZ refusé pendant Charge,
  Sprint après `END_PLAYER_TURN`), toutes les mesures sur de VRAIS rosters
  (`buildEngineSimInput`) et `full-match.invariants.test.ts`. Récit
  [`docs/roadmap/sessions/2026-10-05-pro-league-lot1-match-complet.md`](./docs/roadmap/sessions/2026-10-05-pro-league-lot1-match-complet.md).
- **2026-10-05** : **Pro League lot 2 « le journal rejouable »** (change
  OpenSpec `pro-league-replay-journal`, archivé le 2026-10-06, `ENGINE_VER` 0.28.0). Un flux de dés
  PAR PAS (`${seed}:move:${n}` / `drive:${n}`, l'IA tire à part) ; journal
  `{ v: 2, seed, initialState sans gameLog, steps[{ move, drive?, dice }] }`
  dont `replayJournal` re-dérive les états BIT À BIT (13,5 Ko compressés
  contre 2,27 Mo) ; payload v2 `{ v, events, journal }` avec `fullReplay`
  DÉRIVÉ côté serveur (contrat de l'API inchangé, v1 lisible) ; feuille de
  match papier `renderMatchSheet` (`?format=sheet` admin) ; pas par
  ACTIVATION dans le viewer. Deux pièges : `calculateMatchResult` mutait
  `matchStats` en place (fuite par le lookahead de l'IA ⇒ rejeu divergent au
  pas 496 — toute fonction appelée par l'IA en simulation doit être pure), et
  un TD obtenu par POUSSÉE laissait un `pendingFollowUpChoice` ouvert
  (`awardTouchdown` l'efface). Récit
  [`docs/roadmap/sessions/2026-10-05-pro-league-lot2-journal-rejouable.md`](./docs/roadmap/sessions/2026-10-05-pro-league-lot2-journal-rejouable.md).
- **2026-10-05** : **Pro League lot 3 « le cerveau du coach »** (change
  OpenSpec `pro-league-coach-brain`, archivé le 2026-10-06, `ENGINE_VER` 0.29.0). Un COACH par
  équipe (`packages/sim-engine/src/coach/`) remplace l'évaluateur glouton du
  full driver : plan de drive COLLANT (ré-évalué sur évènement seulement),
  activations ENTIÈRES scorées `P × gain − (1 − P) × coût du turnover` avec
  les probabilités DU MOTEUR (jamais une transcription : un modèle maison de
  soutiens annonçait deux dés là où le moteur en lançait un), fonction de
  valeur LOCALE (contribution par joueur, ~1 s par match), cage ancrée sur
  la case VISÉE du porteur (sinon elle le retient), libération du porteur
  avant son esquive, ordre canonique quasi strict, un TD vaut toujours 1000
  de PLUS que rester. Le bench CI mesure le full driver (20 matchs par duel,
  tolérance 0,3). HUIT bugs du moteur trouvés par le bench (ramassage
  rejoué par le porteur à chaque case, ballon coincé sous un joueur au sol,
  ballon emporté en réserve, pas de remise en jeu, soutiens exigeant des PM,
  dernier joueur coupé après une case, 9 tours par mi-temps et 2e mi-temps
  engagée par le dernier marqueur via `halfKickingTeam`). Mesuré : 0,5 →
  1,5-1,9 TD par match (référence FUMBBL 2,1-4,1), calibrage en suite.
  Récit
  [`docs/roadmap/sessions/2026-10-05-pro-league-lot3-cerveau-du-coach.md`](./docs/roadmap/sessions/2026-10-05-pro-league-lot3-cerveau-du-coach.md).
- **2026-10-05** : **Pro League lot 4 « l'évolution persistée »** (change
  OpenSpec `pro-league-coach-evolution`, archivé le 2026-10-06, `ENGINE_VER` 0.30.0). Le coach
  d'une équipe devient une PERSONA persistée (`ProCoach` : nom, philosophie,
  profil VIVANT, ANCRE, mémoire, expérience ; `ProCoachMemory` append-only
  avec les raisons). Adaptation BORNÉE et EXPLIQUÉE, sans self-play
  (`coach/adaptation.ts`, pur) : récompense par drive, EMA par stratégie,
  pas de 2 points max par match vers ce que les stratégies qui rapportent
  tirent (`STRATEGY_INFLUENCE`), dans `ancre ± 15`, rappel vers l'ancre
  sans signal. Trois règles à retenir : un réglage admin POSE L'ANCRE (et y
  ramène le vivant), sinon l'évolution défait le curseur ; l'évolution se
  joue APRÈS le commit du match, par côté isolé, jamais pour un match de
  test ; la forme (`ProTeamRoster.form`, enfin écrite : hot +15 / cold −15 /
  retour vers 50) module l'ORDRE des actions à dés, jamais les dés — sans
  forme, le bench se re-tamponne à l'identique. Les profils sont FIGÉS dans
  le journal du replay. Récit
  [`docs/roadmap/sessions/2026-10-05-pro-league-lot4-evolution-persistee.md`](./docs/roadmap/sessions/2026-10-05-pro-league-lot4-evolution-persistee.md).
- **2026-10-05** : **Pro League lot 5 « l'exploitation »** (change OpenSpec
  `pro-league-exploitation`, archivé le 2026-10-06, pas de bump : les issues ne changent pas). Les
  simulations sortent de l'event loop : pool de `worker_threads` dans le
  sim-engine (`createSimPool`), pool unique côté serveur
  (`services/pro-league-sim-pool`, `PRO_LEAGUE_SIM_WORKERS`, inline en test),
  cotes sur 50 runs parallèles. Transition `ready → completed` enfin écrite
  (`completedAt` = `scheduledAt + durée du replay`, UPDATE conditionné au
  statut), rétention des replays (365 j, hors saison en cours), bench
  nocturne sur la matrice complète, healthcheck `simPool` + `liveCompletion`.
  Piège : un worker `.ts` ne résout pas ses imports sans extension avec les
  hooks tsx hérités par `execArgv` — il s'amorce par un `.mjs` qui appelle
  `register()` de `tsx/esm/api` (tsx est dépendance de production du
  sim-engine). Récit
  [`docs/roadmap/sessions/2026-10-05-pro-league-lot5-exploitation.md`](./docs/roadmap/sessions/2026-10-05-pro-league-lot5-exploitation.md).
- **2026-10-06** : **Exploration « que vendre en Couronnes après les dés ? »**
  (`/opsx:explore`, aucun code). Constat : hors Pro League, UN puits (thèmes
  de dés) et AUCUN robinet (seul l'admin crédite ; le type `BADGE` n'est
  jamais écrit). Décisions : Couronnes 100 % gagnées (pas d'euros, pas assez
  de matière ni d'utilisateurs), couleurs d'équipe débloquées par COACH,
  joker de pronostic enterré, plateau en ligne hors périmètre (jeu sur table,
  feuille saisie après coup). Sources : la feuille validée (participation,
  pas victoire — donc insensible à l'invalidation), les succès, un plafond ;
  pas de bonus quotidien ; plafond par SAISON DE LIGUE (la coupe tient lieu
  de saison). Puits retenus, par ordre : PALETTES NOMMÉES d'équipe (achetées
  par le coach, choisies par équipe, slug stocké sur `Team`, couleurs en
  données éditables en admin), épitaphe. Bonus d'inscription RÉDUIT (250
  proposé). En attente : Gazette de la rencontre, impression (les coachs
  n'impriment pas). Un support nouveau naît
  avec une base gratuite, seuls ses styles se paient ; un habillage qui
  signale un statut est dérivé et gratuit. Voir
  [`docs/roadmap/explorations/2026-10-06-boutique-couronnes.md`](./docs/roadmap/explorations/2026-10-06-boutique-couronnes.md).
- **2026-10-07** : **Les Couronnes se gagnent en jouant** (change OpenSpec
  `crowns-earning`, #1066, archivé le 2026-10-07). Premier robinet hors Pro
  League : chaque côté d'une feuille validée (ligue et coupe, 25), chaque
  succès (50) et le bonus de bienvenue réduit (250), plafond de 500 par saison
  de ligue sur les seules feuilles. Rattrapage à la LECTURE de
  `GET /crowns/me` (flag `crowns`), registre `CrownsReward` à clé de source
  unique et globale, un passage = une opération `REWARD` réf. `rewards:<uuid>`
  détaillée au journal, barème servi au bloc « Comment gagner des Couronnes »
  (profil + en-tête de la Boutique), registre lisible en admin. Au passage, les
  quatre derniers écrivains « solde lu ± montant » du wallet deviennent
  atomiques. Flag toujours en recette.
- **2026-10-07** : **Quotas de poule** (retour commissaire, ligue Kraken :
  « 4 qualifiés par poule » affichés « 8 par poule ») — le panneau de
  lancement des play-offs (ligue et coupe) annonce un TOTAL détaillé par
  poule, les tailles en nombre d'équipes ; en ligue, le quota se corrige
  jusqu'au bracket ; la création de poule garde le dernier quota. Change
  OpenSpec `playoff-pool-quota-clarity` (#1068, archivé le 2026-10-07 ; specs
  vivantes `league-playoff-launch` et `cup-playoffs`).
- **2026-10-08** : **Saisie complète ou simplifiée des feuilles de coupe**
  (change OpenSpec `cup-sheet-entry-mode`). Une coupe choisit son mode de
  saisie (`Cup.sheetEntryMode`, `null` = complète, une coupe neuve naît
  simplifiée sans `@default`) ; la simplifiée est la feuille de la LIGUE dont
  on retire des champs — mêmes onglets, libellés et parcours — et ne garde que
  le forfait et les cinq gestes que comptent classement et tops. Profil de
  saisie unique (`lib/sheet-entry-profile`) lu par la page ET la feuille
  papier PDF ; Élimination sur Agression sans gravité marquée
  `meta.eliminated` ; mode modifiable à tout moment ; carte d'aide
  `#saisie-de-coupe`. Au passage, `LeagueMatchEvent.meta` passe en `Json?`
  dans le miroir SQLite (l'e2e ne pouvait écrire aucun `meta`).
- **2026-10-11** : **Clés API d'administration** (change OpenSpec
  `admin-api-keys`) — pour qu'un agent Claude Code lance des tests sur le
  serveur sans mot de passe : modèle `ApiKey` (empreinte SHA-256, préfixe
  `nak_`, portée `read`/`write`, expiration, dernier usage), authentification
  par `Bearer`/`X-API-Key` dans les quatre parseurs, `sessionOnly` sur la
  gestion des clés, l'impersonation et le compte courant, `apiKeyId` dans les
  deux journaux, page `/admin/api-keys`, smoke test distant
  `pnpm smoke:remote`. Doc [`docs/admin-api-keys.md`](./docs/admin-api-keys.md).
- **2026-10-17** : **Une coupe offre ce qu'offre une ligue** (change OpenSpec
  `cup-league-parity`, #1077, archivé le 2026-10-17 ; specs vivantes
  `cup-team-roster`, `cup-predictions`, `cup-leaderboards`, `cup-calendar`) — fiche de roster d'inscription et liens depuis tous
  les noms d'équipe, feuilles à valider (carte, notification, page), « mes
  prochains matchs », relance de ronde, date convenue notifiée, page de
  statistiques, pronostics polymorphes (modèle, règlement, routes, pages),
  palmarès champion + Oracle ; feuille PDF : les coups de pouce rappelés sur
  la page de chaque équipe. Captures avant / après sur l'application réelle
  (`tests/screenshots/before-after/`, `docs/screenshots/cup-parity-*`).
- **2026-10-20** : **Retrait d'équipe par le commissaire et double validation
  des feuilles de coupe** (change OpenSpec
  `cup-team-removal-and-sheet-double-validation`) — le commissaire (ou un
  admin) retire l'équipe d'un coach inscriptions closes et en cours de coupe
  (bloqué par une rencontre ouverte ; résultats acquis, ligne `withdrawn`,
  plus d'appariement ni de qualification ; coach notifié
  `cup.team_removed`) ; option `Cup.sheetDoubleValidation` : le commissaire
  attend la soumission des deux coachs (hors forfaitaire), bouton désactivé
  sur la feuille, soumission enfin ouverte au commissaire-coach.
- **2026-10-24** : **Le Fan Dévoué offert est réservé aux équipes de ligue**
  (change OpenSpec `league-only-free-dedicated-fan`) — construction à 0 fan,
  chaque fan facturé (builder, coupe, création depuis un roster, IA) ; fan
  offert accordé à l'inscription en ligue (prix d'un fan en trésorerie au
  plafond) et repris au retrait, à la suppression par le commissaire ou de la
  ligue (transféré si l'équipe reste en ligue ailleurs) ; marqueurs
  `Team.leagueFreeFan` (trois états) et `LeagueParticipant.freeFanGrant` ;
  règle pure partagée serveur / web ; plus de repli `|| 1`. Sans rattrapage
  de l'existant.
- **2026-10-29** : **Feuille à jour, PSP complets** (retour testeur Discord,
  change OpenSpec `match-sheet-freshness-and-spp`) — une feuille de ligue ne
  s'ouvre plus avant la clôture des journées précédentes de ses deux équipes
  (bypass commissaire), se signale périmée quand une autre feuille de
  l'équipe est validée ou invalidée après son gel, et se met à jour d'un
  clic avant toute soumission ; une élimination soignée (Apothicaire,
  Régénération) reste une sortie qui rapporte ses PSP (issue « Aucune
  séquelle ») ; le Lancer Sécurisé rapporte 1 PSP au lanceur ; rattrapage
  du passé par `CASUALTY_RULE_VERSION = 2`.
- **2026-11-15** : **Blog des compétitions et coupes privées alignées**
  (change OpenSpec `competition-blog`, #1087, archivé le 2026-11-15 ; specs
  vivantes `competition-blog` et `cup-visibility`) — un blog par ligue et par coupe
  (`CompetitionPost` ligue XOR coupe, commentaires, réactions), écrit par les
  membres actuels, lu comme la compétition, modéré par le commissaire, derrière
  le flag `competition_blog` ; au passage, `services/competition-access` rend
  une coupe privée introuvable (404) hors de ses membres sur TOUTES ses
  lectures. Doc [`docs/competition-blog.md`](./docs/competition-blog.md).
