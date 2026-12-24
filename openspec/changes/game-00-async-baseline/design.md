# GAME-00 — Référence du 24 décembre 2026

[Roadmap](../../../docs/roadmap/jeu-en-ligne-async-solo.md) · main 7fef7a72 · [tests](../../../apps/server/src/services/game-00.test.ts)

## Observations reproductibles

Lancer depuis la racine `pnpm --filter @bb/server exec vitest run src/services/game-00.test.ts`. Cinq tests exécutés en isolation avec Vitest 2.1.9 sur les fichiers main. Les services processMove, getUserTeamSide et markTurnDeadline sont réels. Prisma, calcul métier et effets externes sont simulés. Les tests décrivent les risques actuels et devront évoluer avec les corrections.

| Situation | Observation | Cible |
|---|---|---|
| Deux appels sur une même lecture | Deux réponses positives et deux Turn numéro 2 | Une transition par révision |
| Nouvelle soumission après perte de réponse | Le moteur est rappelé et le faux moteur accepte à nouveau | Renvoyer le reçu sans nouveau calcul |
| Erreur Match après Turn | Insertion conservée dans le double de stockage, aucune diffusion | Annuler les deux écritures |
| Tour A et choix défenseur B | NOT_YOUR_TURN avant appel moteur | Autoriser B uniquement pour la décision attendue |
| Deux calculs à trois heures d’écart | Le délai glisse de trois heures | Décider du budget de tour et des fenêtres de réaction |

Ces observations ne prouvent ni un double déplacement légal sur le plateau ni un incident de production. Les tests de transport réel et de concurrence PostgreSQL restent à effectuer.

## Carte des écritures à migrer

Chemins relatifs à apps/server/src. Rechercher aussi les écritures indirectes avant toute contrainte globale.

| Entrée | État actuel | Point de vigilance |
|---|---|---|
| routes/match.ts et game-actions.ts | services/move-processor.ts lit les tours, appelle applyMove puis écrit Turn et Match séparément | Le client submitMoveWithFallback retente en HTTP après 5 s. Partager le même reçu. |
| routes/match-lifecycle-handlers.ts et services/match-start.ts | Sélections par ordre de création, chargement des deux équipes, initialisation et changements de statut | Vérifier les deux propriétaires, la compatibilité des éditions et du format avant gel. Le démarrage utilise teamA.ruleset. Examiner la mise à jour des absences avant tout amical. |
| services/inducement-processor.ts et routes/match-kickoff-handlers.ts | Écritures de préparation et engagement | Couvrir les confirmations concurrentes et les tours sans snapshot. |
| services/ai-setup.ts, ai-kickoff.ts et ai-loop.ts | Écritures IA distinctes, applyMove direct dans la boucle | Même sérialisation des mutations et arrêt sur choix humain. |
| services/async-match.ts | Échéance 24 h par défaut, plage 1–168 h, END_TURN forcé par balayage | Relire échéance, décision et révision dans la transaction. Maintenir le minuteur temps réel séparé. |
| services/match-cancel.ts et fin dans move-processor.ts | Statut terminal et effets permanents | Arbitrer annulation contre dernière commande. Préserver la validation physique des classements de ligue. |
| game-resync.ts et services/game-broadcast.ts | Lecture du dernier Turn et diffusion après mutation | Aligner sur le dernier snapshot valide, ne pas exposer le contexte privé. |

Le portail online_play et le mode async sont des contrôles distincts. La liste /me/matches/async filtre les parties actives et trie par currentTurnUserId. Ne pas en déduire que l'invitation avec deux équipes du site fonctionne de bout en bout. Vérifier les projections de seed et les permissions à la reprise. La DB reste la référence pour les équipes et les modifications spécifiques à une compétition.

Le runner de packages/game-engine/src/resolution contrôle versions, choix et journal pour MOVE et BLOCK. Les adaptateurs d'esquive et blocage sont opt-in. Une reprise doit conserver la procédure et les jets. Ne jamais repasser sur le moteur historique après un début de résolution. Pour l'IA, conserver les tests de boucle IA contre IA, de compétences et de placement comme base. La qualité tactique et le taux de terminaison n'ont pas été mesurés ici.

## Migration proposée pour GAME-01

1. Auditer doublons, trous de numérotation et entrées sans gameState. Sauvegarder les historiques. Ajouter révision, reçu unique par match et requestId, snapshot courant et version de procédure de façon additive. Alimenter par lots depuis le dernier état valide. Comparer les lectures avant bascule. Ne pas déduire la révision du nombre de lignes.
2. Préférer une transaction courte avec mise à jour conditionnelle de la révision à un verrou en mémoire qui ne couvre qu'une instance. Authentifier puis rechercher le reçu avant de rejeter une révision ancienne. Vérifier acteur et contenu identiques. Réserver la transition, écrire état, Turn, échéance et reçu ensemble. Après commit seulement, diffuser et traiter les effets idempotents.
3. Migrer ensemble les producteurs d'un même match. Tester deux connexions PostgreSQL, réponse contre expiration, échec après insertion, reconnexion et retry HTTP avec la même clé. Convertir les trois premières observations en garanties. GAME-02 ajoute décisionnaire et reprise du journal, GAME-03 fixe le budget de tour.
4. Activer sur nouveaux matchs pilotes. Garder les anciennes parties sur leur version. Si nécessaire arrêter les nouvelles créations pilotes, conserver les données et le lecteur de reprise des parties engagées. Valider ensuite le parcours de deux comptes jamais connectés simultanément.
