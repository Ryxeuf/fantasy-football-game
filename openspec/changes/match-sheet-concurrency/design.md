# Contrat de la feuille partagée

L’API expose une révision du contenu. Une sauvegarde de panneau transmet les champs modifiés et leurs valeurs de départ dans `base`. Une opération ciblée peut transmettre la révision du contenu consulté. Le serveur lit l’état courant sous verrou, vérifie les droits par équipe et renvoie `409 sheet_conflict` avec les champs contestés si les valeurs diffèrent. Les couples météo et tirage au sort sont comparés ensemble. Les anciennes requêtes d’écriture dépourvues de version reçoivent `409 sheet_reload_required`.

L’ouverture concurrente renvoie la même ligne avec son gel initial. Les soumissions sont dérivées des horodatages enregistrés sous verrou. Elles exigent la révision consultée. Les modifications communes annulent les deux soumissions. Les modifications propres à une équipe annulent la soumission de cette équipe. L’invalidation efface les accords précédents.

Un ajout au journal porte un identifiant de tentative. Une nouvelle tentative avec le même identifiant retrouve l’action enregistrée. Un doublon possible reçoit `409 sheet_event_duplicate` et peut être ajouté comme action distincte par confirmation. Les identifiants de tentative sont conservés si l’action est retirée.

La transaction verrouille la feuille avant de relire son contenu et applique le résultat avec la validation. Le verrou de rencontre et de ronde coordonne la validation avec les autres écritures de résultats de ligue. Les notifications sortent après le commit. Les schémas PostgreSQL et SQLite ajoutent deux compteurs initialisés à zéro et la table des tentatives du journal. Appliquer le schéma par la procédure de déploiement habituelle avant de servir le code.

## Feuilles existantes

Les deux soumissions déjà présentes avec un ancien statut unilatéral sont reconnues dans la feuille et la file du commissaire. La requête suivante donne les identifiants à vérifier avant toute reprise en base.

```sql
SELECT id, "pairingId", "cupPairingId", status, "submittedByHomeAt", "submittedByAwayAt"
FROM "LeagueMatchSheet"
WHERE status IN ('submitted_home', 'submitted_away')
  AND "submittedByHomeAt" IS NOT NULL
  AND "submittedByAwayAt" IS NOT NULL;
```

Le commissaire vérifie les actions identiques dans le journal. Une feuille déjà validée est corrigée au moyen de l’invalidation et de la revalidation, sous réserve de la fenêtre métier. Un événement historique identique peut représenter une action réelle distincte.

## Vérification PostgreSQL

Sur une base jetable initialisée à partir de `prisma/schema.prisma`, exécuter `MATCH_SHEET_DB_TEST=1 pnpm --filter @bb/server test league-match-sheet-concurrency.test.ts` avec le `DATABASE_URL` de la base de test. La suite ordinaire n’utilise pas cette base. Les parcours HTTP de ligue et de coupe restent dans la suite E2E SQLite.
