# ADR P0 — Résolution interruptible des actions

Nous retenons le **rejeu strict d’une commande** pour la tranche pilote. Cette approche repart d’un seul état d’origine, conserve les résultats des jets et reprend au prochain choix. Les règles continuent de s’exécuter dans l’ordre métier, y compris quand le coach décisionnaire change au milieu de l’action. Le prototype est interne à `@bb/game-engine` et s’exerce via les tests et le benchmark.

## État de référence

- Base `447606b2`, NuffleArena `1.266.2`, moteur `1.0.0`, pnpm `9.7.0`. Le premier passage a relevé 6 109 tests verts pour `@bb/game-engine`. Les commandes de contrôle utilisent Node 22 à l’image de la CI. [Scripts du moteur](../packages/game-engine/package.json) · [CI](../.github/workflows/ci.yml)
- `applyMove` et `getLegalMoves` partagent les états d’attente spécialisés. Les choix de relance, dés de blocage, poussée, poursuite, Délestage, Démarquage, apothicaire et événements de coup d’envoi passent par ces états. Le registre de compétences calcule les modificateurs et les effets qu’appellent les handlers. [Dispatcher](../packages/game-engine/src/actions/actions.ts) · [Coups légaux](../packages/game-engine/src/actions/legal-moves.ts) · [Registre](../packages/game-engine/src/skills/skill-registry.ts)
- HTTP et Socket.IO utilisent `processMove`. Le serveur détermine le côté de l’utilisateur, compare ce côté à `currentPlayer`, injecte le RNG et écrit un `Turn` avec son état. Les mises à jour de match et les effets de ligue suivent dans ce flux. La boucle IA serveur et l’expiration asynchrone ont aussi leurs appels directs à `applyMove`. [Traitement serveur](../apps/server/src/services/move-processor.ts) · [Boucle IA](../apps/server/src/services/ai-loop.ts) · [Échéance asynchrone](../apps/server/src/services/async-match.ts)
- Le web applique certaines actions localement. Le mobile calcule les actions légales à partir du moteur partagé. La lecture des matchs s’appuie sur les snapshots de `Turn`, tandis que le simulateur a déjà un journal versionné de coups et de dés et reconstruit ses états avec des flux RNG par coup. [Application web](../apps/web/app/play/%5Bid%5D/utils/apply-or-submit-move.ts) · [Application mobile](../apps/mobile/app/play/%5Bid%5D.tsx) · [Lecture des snapshots](../packages/game-engine/src/core/replay.ts) · [Journal du simulateur](../packages/sim-engine/src/replay/journal.ts)

### Éditions et formats de la tranche

| Édition et format | Références de règles | Portée de la P0 |
| --- | --- | --- |
| Saison 2 · 11 | Livre Second Season et [FAQ de mai 2025](https://assets.warhammer-community.com/eng_29-05_blood_bowl_faq_errata-s5alrome7m-3ic3dmiws6.pdf) | Caractérisation de l’esquive et de sa relance, comparaison de l’état final avec le moteur actuel. |
| Saison 2 · Sevens | [Death Zone](https://www.warhammer-community.com/en-gb/articles/AV6dIws9/blood-bowl-death-zone-opens-up-new-ways-to-play/) et errata de mai 2025 | Référence pour les variantes de placement et de tour avant migration des règles Sevens. |
| Saison 3 · 11 | [Livre Third Season](https://www.warhammer-community.com/en-gb/articles/prxigetv/sunday-preview-the-third-season-of-blood-bowl-is-underway/) et [FAQ de mai 2026](https://www.warhammer-community.com/en-gb/articles/wqewdcvv/blood-bowl-faqs-games-designers-notes/) | Caractérisation de l’esquive et de sa relance, comparaison de l’état final avec le moteur actuel. |
| Saison 3 · Sevens | [Spike! Journal Sevens et notes officielles](https://www.warhammer-community.com/en-gb/articles/f0owm2ar/designers-notes-on-blood-bowl-sevens/) | Le benchmark passe le format au runner avec 14 joueurs. La conformité des règles du format reste à vérifier dans le livre. |

Le mode `full` ou `simplified` est une configuration indépendante de l’édition et du format. Les contraintes de sélection de roster sont déjà définies par format. [Configuration du moteur](../packages/game-engine/src/core/rules-config.ts) · [Contraintes de format](../packages/game-engine/src/rosters/formats.ts)

Les tests reproduisent l’esquive à 3+ avec un 2, puis le refus ou une relance à 5. À force exactement double, les helpers calculent trois dés pour le côté le plus fort. La release publique Phone Bowl étudiée en calcule deux. Vérifier le seuil dans les livres avant toute correction. Le Tacle plongeant est actuellement automatique dans NuffleArena. La FAQ Saison 3 traite l’ordre des réactions à l’esquive et servira à fixer la fenêtre de décision en P1. [Tests de caractérisation](../packages/game-engine/src/resolution/legacy-characterization.test.ts) · [Tacle plongeant](../packages/game-engine/src/skills/skill-bridge.ts) · [Notes de la FAQ Saison 3](https://www.warhammer-community.com/en-gb/articles/wqewdcvv/blood-bowl-faqs-games-designers-notes/)

## Décision de conception

| Approche | Conséquence pour NuffleArena |
| --- | --- |
| États spécialisés actuels | Réutilisation immédiate des handlers. Chaque nouvelle interruption doit toutefois mettre à jour le dispatcher, les coups légaux et les consommateurs de ces états. |
| Pile explicite de procédures sérialisables | Reprise directe au dernier point d’arrêt. Chaque procédure doit définir son étape et sérialiser ses variables intermédiaires. Cette option reste disponible si les chaînes longues dépassent le budget de rejeu. |
| Rejeu strict | Les règles restent séquentielles. Chaque reprise reclone l’origine et consomme le journal dans l’ordre. Le coût augmente avec le nombre d’interruptions et la taille de l’état. |

Les clés métier identifient chaque jet, décision ou événement dans la commande. Le journal vérifie aussi le motif et l’acteur du jet, le coach et les options du choix ainsi que le contenu de l’événement. Les entrées déjà enregistrées sont relues sans nouveau tirage. Le runner s’arrête sur une divergence même si une procédure intercepte l’erreur. Le contexte est fermé à la fin de chaque exécution. Le schéma, la version de procédure, l’édition, le format et la révision figurent dans le contexte JSON. Le budget par défaut est de 128 étapes journalisées.

Le runner attend un état d’origine fourni par le moteur et un contexte de reprise issu du stockage de confiance. La frontière serveur fournira l’identité authentifiée et le RNG. Le retour des seuls événements nouveaux couvre le rejeu d’une commande. La déduplication des requêtes concurrentes et des effets permanents relève de la transaction du futur point d’intégration.

## Mesure et suite

```sh
pnpm --filter @bb/game-engine exec tsx benchmarks/resolution.ts
```

Le script mesure l’exécution initiale et une ou deux reprises, chaque fois avec un aller-retour JSON. Il utilise 200 entrées de journal dans l’état, 200 parcours de chauffe et 2 000 mesures par scénario. Le volume indiqué est le plus grand contexte JSON brut par scénario. La charge est synthétique et couvre les clones et la sérialisation, sans trafic réseau ni base de données.

Mesure locale sous Node `22.23.5`.

| Joueurs par équipe | Décisions | Contexte max. (octets) | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | --- | --- | --- | --- | --- |
| 7 | 1 | 27 594 | 1,46 | 1,72 | 1,96 |
| 7 | 2 | 28 049 | 2,12 | 2,47 | 2,76 |
| 11 | 1 | 29 201 | 1,54 | 1,85 | 2,26 |
| 11 | 2 | 29 656 | 2,27 | 2,62 | 2,85 |

La vérification CI locale sous Node 22 a terminé ses 14 tâches de tests hors Playwright. Le moteur passe 6 148 tests, dont 39 dans le dossier du prototype. Les mesures couvrent la taille du contexte sérialisé. L’usage mémoire du processus et les actions longues restent à mesurer.

La P1 peut adapter une esquive au moteur actif derrière une option par match. Elle devra vérifier le chemin de refus, la reprise après déconnexion et les réponses concurrentes, puis un blocage avec choix adverse. `processMove` devra distinguer le coach décisionnaire de l’équipe active. Chaque match commencé gardera sa version du moteur jusqu’à la fin. Les lecteurs actuels assureront la compatibilité des replays existants. La décision sur une pile explicite pourra être revue avec les mesures sur blocages imbriqués et parties longues.

Le contrat de l’adaptateur d’esquive est documenté dans le [lot P1-01](superpowers/plans/2026-12-04-dodge-resolution-p1.md). Le [lot P1-02](superpowers/plans/2026-12-04-block-resolution-p1.md) couvre le blocage simple et la décision sur les dés.
