# Plan P1-01 de résolution de l’esquive

L’adaptateur du moteur rejoue un `MOVE` d’esquive avec les handlers existants. La décision de relance conserve le même état projeté et les mêmes choix `REROLL_CHOOSE`. Le contexte de rejeu accompagne la transition côté appelant. Les matchs existants continuent d’utiliser le dispatcher habituel jusqu’au raccordement serveur.

1. Ajouter des scénarios différentiels pour les chemins réussite, refus, relance réussie, relance ratée et conséquences. Recharger le contexte JSON, relancer la transition et comparer l’état au résultat des deux coups legacy.
2. Donner des identifiants aux jets depuis les points d’appel des règles utilisés par l’esquive et ses conséquences. Les fonctions appelées avec un RNG standard gardent leur flux et leurs notifications. Le RNG de résolution lève une erreur s’il reçoit une demande de tirage qui ne porte pas de motif.
3. Ajouter `startDodgeResolution` et `resumeDodgeResolution` au moteur. L’appelant peut sélectionner le pilote pour un match et conserver `ReplayContext` en dehors de `GameState`. L’adaptateur de reprise accepte `REROLL_CHOOSE` avec la révision et l’identifiant du choix. Tester l’acteur, la réponse invalide, les réponses périmées, la corruption de trace et les rencontres exclues du pilote.
4. Vérifier la parité, les suites moteur et les consommateurs. Ouvrir la PR. Le raccordement serveur, les reçus idempotents, la concurrence et les tests Playwright sont prévus avec les lots de persistance et d’interface.

## Contrat de la tranche

- `startDodgeResolution` reçoit le `GameState`, le format, la commande `MOVE`, son identifiant et la révision de départ. Le côté authentifié et le RNG sont des arguments distincts. Un mouvement légal hors de la tranche renvoie `unsupported` avant tout tirage. Cela couvre les mouvements sans esquive, les esquives combinées à une course et les débuts d’activation qui demandent un jet de trait.
- En attente, `state.pendingReroll` conserve le dialogue existant. Le moteur renvoie aussi le choix typé et le contexte JSON privé. L’appelant conserve ce contexte en dehors de l’état envoyé aux clients et ajoute `decisionId` et `expectedRevision` au `REROLL_CHOOSE` transmis à `resumeDodgeResolution`.
- Le résultat de reprise conserve les jets déjà enregistrés et renvoie seulement les événements nouveaux. Si l’esquive ouvre ensuite une décision de ramassage ou d’apothicaire, le résultat de la tranche comprend l’état legacy nécessaire à cette décision.
- Les tests comparent les états complets des deux chemins après sérialisation. Ils couvrent aussi la relance de compétence, Solitaire, les dés adverses de Poursuite et les dés de conséquence, dont la blessure, la gravité et les rebonds bornés.

La persistance révisionnée et les reçus de requête restent nécessaires avant d’activer ce parcours en multijoueur. La révision protège une reprise effectuée à partir du contexte courant. Elle doit être confirmée atomiquement au moment de publier le résultat.
