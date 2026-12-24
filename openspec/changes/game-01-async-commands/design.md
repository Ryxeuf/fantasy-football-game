# Contrat et reprise

Le plateau génère un UUID avant le premier envoi. HTTP et Socket.IO transportent les mêmes champs move, requestId et expectedRevision. L’identité provient de la session. Un ancien snapshot commence à la révision zéro. Le serveur conserve commandRevision dans gameState et le reçu dans le payload du Turn, sans migration.

La transaction verrouille la ligne du match actif par écriture conditionnelle avant lecture du journal. Après contrôle du participant, elle recherche le reçu par match, utilisateur et identifiant avant de vérifier le statut et la révision. Un reçu identique restitue le résultat initial même après clôture. Un contenu différent ou une révision dépassée produit un conflit HTTP 409. Le numéro suivant dépend du plus grand numéro enregistré. Le moteur, le tour, le prochain coach, la clôture et le délai partagent la transaction. La diffusion et les traitements de fin suivent le commit.

L’IA de jeu revérifie son snapshot sous verrou. Le traitement des expirations compare le dernier numéro et l’échéance. Le client ignore un plateau de révision inférieure. La resynchronisation recherche le dernier snapshot même si un événement technique le suit.

## Limites et validation

Le parcours du journal est linéaire et le verrou peut mettre à jour le champ technique updatedAt. Mesurer la contention avant de normaliser les reçus. Une interruption après commit peut perdre une notification, sans rejouer le coup. Les automatismes de préparation et de coup d’envoi restent distincts. La politique de délai relève de GAME-03.

Pour vérifier deux instances, connecter deux serveurs à la même base de test, envoyer deux identifiants distincts à révision zéro et vérifier un succès et un conflit. Redémarrer, renvoyer le gagnant via l’autre transport puis relire le plateau. Attendre un seul tour supplémentaire et une révision égale à un.

## Test PostgreSQL reproductible

Définir GAME_TEST_POSTGRES_URL vers une base PostgreSQL de test dédiée portant le schéma Prisma courant. Depuis apps/server, exécuter `pnpm exec vitest run src/services/game-01.postgres.test.ts`. Sans cette variable, le scénario est ignoré. Le test utilise deux clients concurrents puis un troisième après déconnexion et rechargement du module. Les utilisateurs et le match sont isolés par UUID et nettoyés en fin de test. Le moteur et les notifications sont simulés.
