# OPS-01 · Surveillance et reprise

## Localiser un échec

Consulter le registre Prometheus existant sur `/metrics` avec le jeton d’exploitation configuré. Le compteur `nuffle_operations_total` compte les requêtes observées par le serveur. Les dimensions sont fermées. Aucun identifiant, texte libre ou paramètre de requête ne sert de label.

| Opération | Périmètre |
|---|---|
| team_create | Construction, création depuis un roster et duplication |
| match_create | Création en ligne ou invitation amicale |
| sheet_create | Ouverture de feuille de ligue ou de coupe |
| match_save, sheet_save | Mouvements et trajets, événements et principales écritures de feuille |
| match_resume, sheet_resume | Lecture de l’état ou de la feuille, y compris les rafraîchissements |
| sheet_validate | Validation par le commissaire |

Nombre de réponses par opération et résultat sur quinze minutes

```promql
sum by (operation, outcome) (increase(nuffle_operations_total[15m]))
```

Distinguer `server_error` (5xx), `conflict` (409), `rejected` (autres 4xx), `aborted` (connexion fermée avant la fin), `redirect` et `success` (dont 304). En cas de coupure, relire la révision avant de rejouer une écriture. Une interruption ne prouve pas l’échec de la transaction. Les actions restées hors ligne, les échanges WebSocket et les erreurs métier dans un HTTP 200 ne sont pas mesurés.

## Désactiver puis rétablir

1. Relever l’état global et les exceptions individuelles dans l’administration. En environnement de test, vérifier que FEATURE_FLAGS_FORCE_ENABLED est désactivé.
2. Désactiver le flag ciblé et vérifier la liste du client et l’action API avec un compte ordinaire sans exception. L’écriture invalide le cache du processus courant. Attendre jusqu’à 30 secondes sur les autres processus puis recharger le client.
3. Vérifier séparément les bénéficiaires d’une exception. Couper l’état global conserve leurs accès. Les contrôles de maintenance et de validation des inscriptions ne doivent pas être activés par le rôle administrateur ou le mode forcé.
4. Rétablir l’état initial et contrôler la reprise avec le même compte. Le test de service exerce cette désactivation après mise en cache sur match_sheet_live.

## Restaurer sans toucher à la production

Depuis la racine avec Docker et les dépendances installées, exécuter `bash scripts/db-restore-drill.sh` ou lancer **PostgreSQL restore drill** dans Actions. Le script crée un serveur PostgreSQL 16 sans réseau, matérialise le schéma Prisma, ajoute des données témoins et restaure le dump personnalisé dans une deuxième base vide. Il compare tables, contraintes, flags et journal des migrations. Un échec bloque le test. Le conteneur et les fichiers temporaires sont supprimés à la sortie.

Cet exercice vérifie le processus de restauration. Il ne valide ni la disponibilité ni la fraîcheur des sauvegardes de production. Pour la recette d’exploitation, restaurer une archive autorisée dans un environnement isolé, vérifier le dernier match validé et les droits, puis consigner la date de sauvegarde et le temps de reprise sans publier les données.

## Confidentialité et modération

Les journaux de durée n’utilisent plus les URL brutes. Le contexte de requête conserve le chemin sans paramètres. Pour un signalement, relever l’identifiant de requête et l’heure, sans copier de jeton ni le contenu privé de la feuille. Les contrôles existants des commentaires restent actifs. Les [suites de modération](backlog/openspec-suites.md) à traiter sont le filtrage des noms et descriptions d’équipe et une file de signalements transversale. Aucun nouveau blocage automatique des coachs dans ce lot.
