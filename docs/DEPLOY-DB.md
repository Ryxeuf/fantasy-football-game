# Déploiement de la base de données

## Contexte

Nuffle Arena utilise Prisma avec PostgreSQL en production (voir
`prisma/schema.prisma`). Les données de référence en base font foi ;
les catalogues compilés servent à l'amorçage et au repli.

Le projet applique le schéma par `prisma db push`, et non par
`prisma migrate deploy`.

## Flux automatique et exécution manuelle

Le déploiement exécute `scripts/db-migrate.sh --push` avant la bascule
du serveur. Le script attend Postgres, applique le schéma, puis exécute
les migrations de données versionnées et journalisées dans `DataMigration`.
Un redéploiement ne réapplique pas les migrations déjà terminées.

```bash
./scripts/db-migrate.sh --push
```

Le seed global est réservé à une opération manuelle explicite
(`./scripts/db-migrate.sh --seed`) : il peut écraser des personnalisations
du catalogue et ne doit pas être lancé en déploiement normal.
Pour la migration du 9 décembre, voir
[le rapport d'audit](errata-2026-12-09.md).

## Vérification

Pour confirmer qu'une saison donnée a bien des rosters :

```bash
curl -s "https://api.nufflearena.fr/api/rosters?ruleset=season_3" \
  | jq '.rosters | length'
```

La réponse doit renvoyer un entier positif. La liste des rulesets
supportés est également exposée par l'API via le champ
`availableRulesets`.

## Ajouter un nouveau ruleset

1. Ajouter la valeur à l'enum `Ruleset` dans `prisma/schema.prisma`.
2. Ajouter la valeur dans `RULESETS` / `Ruleset` de
   `packages/game-engine/src/rosters/positions.ts`.
3. Ajouter les rosters correspondants
   (ex. `packages/game-engine/src/rosters/season4-rosters.ts`) et brancher
   la map dans `TEAM_ROSTERS_BY_RULESET`.
4. Pousser sur `main` — le déploiement CI applique automatiquement le
   nouveau schéma et seed les données.

## Futur

Adoption de `prisma migrate deploy` pour tracer l'historique des schémas
et sécuriser les migrations de données : voir le ticket de suivi ouvert
après la correction du bug « Saison 3 vide » sur `/teams`.

## Mémoire incidents

Pour les causes racines et correctifs des incidents de déploiement
(`deploy.sh`, rollback, etc.), voir `docs/DEPLOY-INCIDENTS.md`.
