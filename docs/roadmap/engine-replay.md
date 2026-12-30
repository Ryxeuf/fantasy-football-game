# Reproduire un incident de jeu

Depuis `apps/server`, avec Node et les dépendances du dépôt. Les deux premières commandes lisent la base configurée pour le serveur. Utiliser un accès en lecture seule. La dernière fonctionne sans compte ni base.

```sh
node --import tsx src/scripts/engine-replay.ts verify "$MATCH_ID" 10 14
node --import tsx src/scripts/engine-replay.ts export "$MATCH_ID" 10 14 /tmp/incident.json
node --import tsx src/scripts/engine-replay.ts test /tmp/incident.json
```

10 désigne la révision de départ déjà jouée. 14 est incluse. Choisir les révisions de commande, indépendantes du numéro de tour sur le terrain. Le fichier doit être nouveau. Pour conserver une régression, relire le JSON puis le charger dans Vitest et appeler `verifyJournal(fixture.initial, fixture.steps)`. Ajouter une assertion métier sur le résultat corrigé.

## Ce que vérifie le journal

Chaque commande traitée par `processMove` conserve le camp, le mode de résolution, les versions du contrat et des règles, la révision et les tirages bruts dans `Turn.payload.frame`. Une trajectoire validée peut produire plusieurs lignes. Les dés affichés restent dans `recordedDice`. Le vérificateur repart du premier état et de son éventuelle décision suspendue. Il compare chaque état serveur, jet observé, jeton de reprise et journal de résolution. Il ne modifie aucun match. Incrémenter `engineVersion` en cas de rupture de compatibilité du contrat.

Les anciens tours et les écritures hors de ce processeur (IA autonome, échéance automatique) peuvent interrompre une plage. Repartir du dernier état stable. Un écart indique la révision source du premier mouvement divergent.

## Périmètre de l’export

Démarrer avant une action de Saison 3, hors avant-match. La première version couvre déclaration de mouvement, mouvement, blocage, Blitz, réponse à une décision et fin de tour. Elle reconstruit un plateau avec des identités locales et des compétences du catalogue. Les historiques, cosmétiques et données de compte d’origine sont exclus. Les positions de roster sont génériques. Les phases ou effets complexes qui exigent un contexte supplémentaire peuvent empêcher l’export.

La vérification du journal original précède la reconstruction. Le contrôle de la copie porte sur les joueurs, le ballon, les compteurs, le score, le camp et le nombre d’options en attente. L’export échoue si ces éléments divergent. Le test hors ligne compare ensuite les états complets de la copie. Le scénario conserve les caractéristiques de jeu et les choix tactiques. Le réserver au diagnostic interne.
