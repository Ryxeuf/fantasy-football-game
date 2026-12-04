# Corriger la saisie simultanée des feuilles de match

**Objectif** — Permettre aux deux coachs de renseigner la même feuille en ligue et en coupe, conserver leurs modifications compatibles et rendre les conflits visibles avant la validation.

**Périmètre** — Page web commune, routes Express `/leagues` et `/cup`, service `league-match-sheet.ts`, Prisma sur PostgreSQL et miroir SQLite. Décrire le contrat dans un change OpenSpec couvrant `league-match-sheet` et `cup-match-sheet` au moment de l’implémentation.

## Constat

Quatre scénarios ont été reproduits avec le service actuel et une vraie base, sur PostgreSQL et SQLite. Pour les courses, une barrière de test a garanti que les deux requêtes avaient lu avant la première écriture.

| Scénario | Résultat observé |
| --- | --- |
| Les deux coachs ouvrent une feuille absente | Une création réussit, l’autre remonte une erreur d’unicité Prisma `P2002`. |
| Les deux coachs soumettent un brouillon | Les deux horodatages sont écrits, mais le statut final reste `submitted_away` lors de la reproduction. La notification dépend de la transition vers `both_submitted`. |
| Les deux coachs partent d’une fin de match vide | Domicile enregistre 40 000 po, extérieur enregistre 50 000 po et renvoie la valeur initiale du domicile. Les gains manuels stockés deviennent `null` et 50 000 po. Deux sauvegardes successives suffisent. |
| Les deux coachs saisissent le même touchdown | Le journal contient deux lignes et le score calculé est 2–0. |

L’avant-match et la fin de match sérialisent l’ensemble du panneau. L’avant-match filtre déjà les coups de pouce par côté, mais renvoie aussi les deux popularités, les deux listes de prières et les valeurs communes. La fin de match renvoie les deux côtés, y compris les listes globales de joueurs du match, de bonus PSP et de licenciements. Les opérations spécialisées sur les évolutions, les coups de pouce et les choix de Haine donnent un point de départ pour les droits par équipe. La fusion des choix de Haine doit elle aussi devenir atomique.

La lecture périodique actuelle est limitée à l’avant-match. Une requête déjà partie peut se terminer après une relecture consécutive à la sauvegarde, et chaque réponse appelle `setData`. Côté serveur, l’ajout au journal lit le statut avant l’insertion. Le commissaire lit le journal, applique le résultat, puis marque la feuille validée. Ces chemins exposent un risque de divergence entre la feuille et le résultat appliqué.

## 1. Rendre l’ouverture et les transitions atomiques

**Fichiers** — `apps/server/src/services/league-match-sheet.ts`, routes existantes, `prisma/schema.prisma` et `apps/server/prisma/sqlite/schema.prisma`. Régénérer les clients selon la procédure du dépôt.

- [ ] Couvrir l’ouverture et les soumissions par des tests de concurrence déterministes sur PostgreSQL. Vérifier aussi un deuxième clic du même côté, ainsi que soumission et retrait dans les deux ordres.
- [ ] Inclure le gel initial dans l’insertion de la feuille. En cas de collision sur la clé unique de la rencontre, relire et rendre la feuille gagnante. Conserver les protections d’ouverture de ligue et le roster d’inscription de coupe.
- [ ] Utiliser une transaction courte par feuille et acquérir le verrou de la ligne avant de relire l’état utilisé par une mutation. Une mise à jour atomique d’un compteur de révision en tête de transaction permet de passer par le même client Prisma sur les deux moteurs. Faire participer les écritures du journal, les fusions, le renouvellement du gel et les suppressions administratives à cette protection. Protéger le rattrapage des anciens gels contre une écriture tardive sur des données plus récentes.
- [ ] Appliquer le changement au seul horodatage du côté concerné, puis dériver le statut des deux horodatages dans cette transaction. Une soumission déjà enregistrée conserve son horodatage. Émettre la notification après commit sur la seule transition effective vers `both_submitted`.
- [ ] Vérifier que les deux ouvertures renvoient le même identifiant et que deux soumissions concurrentes donnent deux horodatages, `both_submitted` et un seul déclenchement de notification.

## 2. Enregistrer les modifications des coachs sans écrasement

**Fichiers** — `apps/web/app/leagues/pairings/[id]/sheet/page.tsx`, `_components/MatchSheetPanels.tsx` sous la même page, `use-sheet-auto-refresh.ts`, `apps/server/src/routes/league.ts`, `apps/server/src/schemas/league-match-sheet.schemas.ts` et le service partagé.

- [ ] Ajouter des tests avec deux formulaires ouverts sur la même version. Couvrir deux équipes, deux champs distincts, le même champ partagé, deux choix de Haine sur des joueurs distincts et une modification du budget adverse entre la lecture et l’écriture.
- [ ] Envoyer uniquement les champs et entrées modifiés, avec leur valeur de départ normalisée. Grouper la table et le résultat météo, ainsi que le vainqueur et le choix du toss, pour conserver des valeurs cohérentes. Définir les effacements explicitement.
- [ ] Appliquer les droits côté serveur. Les choix propres à l’équipe suivent le côté possédé et les corrections du commissaire peuvent porter sur les deux côtés. Les listes de joueurs du match, de bonus PSP et de licenciements sont modifiées par côté ou par joueur et fusionnées dans la transaction. Garder la lecture des formats historiques et la restriction du bonus au classement au commissaire. Conserver le parcours d’un coach propriétaire des deux équipes.
- [ ] Comparer, sous verrou, la valeur modifiée avec la valeur de départ et la valeur courante. Appliquer les modifications compatibles, accepter une valeur déjà identique et répondre `409 sheet_conflict` pour une divergence sur le même champ ou groupe. Renvoyer les champs concernés et les valeurs serveur. Recalculer les budgets et autres règles dépendantes à partir de l’état obtenu dans la transaction.
- [ ] Garder le brouillon local pendant les relectures et les erreurs, les étendre aux phases éditables et ignorer les réponses devenues obsolètes. Les champs intacts suivent la version serveur. En cas de conflit, afficher les deux valeurs et demander quelle valeur le coach souhaite conserver. Désactiver la soumission tant qu’une sauvegarde est en cours ou qu’un brouillon reste à enregistrer.
- [ ] Vérifier qu’un ancien onglet doit se resynchroniser avant d’écrire via un ancien contrat, et que les feuilles historiques restent éditables après rechargement. Déployer l’API et le web avec le contrat de sauvegarde cohérent.

## 3. Fiabiliser le journal et l’accord sur le résultat

**Fichiers** — `apps/server/src/services/league-match-sheet.ts`, `league-offline-result.ts`, `cup-match-sheet.ts` sous le même répertoire, schémas Prisma, routes et page de saisie.

- [ ] Ajouter une clé d’idempotence stable pour chaque ajout, générée par le client et protégée par une contrainte unique par feuille. Tester les doubles clics, les nouvelles tentatives après un délai réseau et la répétition d’un retrait. Garder les anciennes lignes du journal lisibles.
- [ ] Pour deux demandes distinctes qui ressemblent à la même action, proposer une confirmation sur le doublon possible. Comparer les attributs disponibles pendant la même transaction, afficher l’évènement déjà enregistré et permettre de confirmer une action réellement distincte. Couvrir la saisie simplifiée, où deux vrais touchdowns peuvent avoir les mêmes champs, et conserver le formulaire en cas d’erreur.
- [ ] Lier les soumissions au contenu consulté. Vérifier la révision du contenu à l’enregistrement de la soumission, indépendamment des changements d’horodatage des soumissions. Règle métier proposée pour OpenSpec — une modification commune rend les deux accords caducs, une modification propre à une équipe rend caduc l’accord de cette équipe, et une invalidation efface les accords précédents. Garder l’exception de forfait et la double validation optionnelle propre à la coupe.
- [ ] Protéger validation et invalidation avec le même verrou. Établir le résultat à partir de l’état verrouillé et transmettre le contexte transactionnel aux mutations de résultat. En ligue, couvrir classement, trésoreries, PSP, blessures et roster. En coupe, couvrir match local, journal et état de la rencontre ou de la ronde. Marquer la feuille validée dans la même unité de travail. Réserver les effets externes aux suites du commit.
- [ ] Tester validation contre ajout, retrait et sauvegarde. Tester une double validation et un échec injecté à mi-parcours suivi d’une nouvelle tentative. Attendre une feuille et un résultat cohérents et une seule application des effets métier.

## 4. Vérifier en conditions réelles et reprendre les feuilles touchées

- [ ] Ajouter les scénarios HTTP aux parcours existants `tests/e2e-api/specs/leagues-match-sheet-flow.spec.ts` et `cup-match-sheet-flow.spec.ts`, puis contrôler le brouillon et les réponses désordonnées dans les tests web. Exécuter les courses sur PostgreSQL avec deux connexions et des barrières déterministes. Exécuter les parcours existants de ligue et de coupe, en modes complet et simplifié.
- [ ] Identifier les feuilles ouvertes dont les deux horodatages sont remplis avec un statut `submitted_home` ou `submitted_away`. Corriger les incohérences certaines et examiner les évènements suspects avec le commissaire. Pour une feuille déjà validée, passer par le parcours d’invalidation et de revalidation si la correction est autorisée.
- [ ] Vérifier avec deux navigateurs que chacun retrouve son travail après actualisation. Pour les collisions réelles, l’écran affiche la valeur concurrente et conserve la saisie locale jusqu’à résolution.
