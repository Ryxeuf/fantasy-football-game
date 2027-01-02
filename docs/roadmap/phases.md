# NuffleArena · Roadmap v3

30 décembre 2026 · Référence initiale [main 1.283.0](https://github.com/Ryxeuf/fantasy-football-game/tree/b3b920bd19b460862296269968443cd8c8672ccc)

Un coach doit pouvoir préparer son équipe, jouer sur table ou en ligne, puis comprendre ses décisions et progresser. La première étape est de terminer une rencontre en confiance, même après une coupure ou une mise à jour.

Cette page fixe les priorités du produit. Les dates de sortie seront décidées après recette. Les lots sans mention de livraison restent à réaliser ou à vérifier. Les priorités portent sur les résultats attendus, même si une partie du code existe déjà.

<a id="depart"></a>
## Par où commencer

| Ordre | Parcours sur table | Jeu numérique |
|---|---|---|
| 1 | Vérifier la fusion de [#1181](https://github.com/Ryxeuf/fantasy-football-game/pull/1181) et tester la même rencontre avec deux comptes | ENGINE-01 — reproduire un tour complet à partir du journal |
| 2 | FDM-05 — horloges, tours et relances | ENGINE-02 — reprendre après déconnexion ou déploiement |
| 3 | FDM-06 — conserver les saisies sans réseau | ENGINE-03 et RULES-01 — rejouer les anomalies et qualifier la Saison 3 |
| 4 | FDM-07 après validation du jeu asynchrone | GAME-UX-01 puis GAME-UX-02 — prévisualiser le risque et tester sur téléphone |

Les deux premières colonnes de travail peuvent avancer indépendamment. Si une seule branche de développement est disponible, commencer par ENGINE-01 pendant la validation du Live, puis FDM-05. Une régression bloquant une partie ou altérant un roster, un résultat ou un paiement passe avant le lot suivant.

## Ce qui existe déjà

| Périmètre | État au point de départ | Ce qui reste à établir |
|---|---|---|
| Gestion | Ligues, coupes, playoffs, pronostics, compendium, profils et badges présents | Recette des parcours publics et privés selon le rôle |
| Site et mobile | [#1175](https://github.com/Ryxeuf/fantasy-football-game/pull/1175) fusionnée. JSON en mode simple, export NAF bêta, manifeste amélioré | Compatibilité XML, installation réelle, traductions hors dictionnaires |
| FDM-00 à 02 | Audit effectué et [#1176](https://github.com/Ryxeuf/fantasy-football-game/pull/1176) fusionnée. Invitation QR ou lien, deux signatures, exhibition sans progression | Activer friendly_sheets pour les comptes de recette et tester deux téléphones |
| FDM-03 et 04 | [#1181](https://github.com/Ryxeuf/fantasy-football-game/pull/1181) ouverte au relevé initial. Navigation, PDF, Live et KO | Confirmer CI, fusion et recette. Vérifier séparément match_sheet_live et competition_pdf_exports |
| Jeu | Services asynchrones, IA, tutoriel, spectateurs, replays et figurines déjà présents dans le dépôt | Qualifier chaque parcours de bout en bout. La présence d’une route ne garantit ni sa disponibilité publique ni sa conformité |

## P0 · Terminer et retrouver une partie fiable

### Sur table

Conserver la feuille de match commune comme source des événements. Le mode classique et le Live écrivent dans le même journal. Préserver les anciens LocalMatch et les résultats de coupe matérialisés par ce modèle.

| Lot | Livraison attendue | Recette de sortie |
|---|---|---|
| FDM-05a | Horloge facultative par tour ou pendule avec réserve individuelle. Durées configurables, départ, pause et reprise | Deux écrans affichent le même côté actif. Calcul à partir du temps serveur. Recharger, passer en arrière-plan ou déployer ne réinitialise rien |
| FDM-05b | Tours, mi-temps, relances et alertes sonores ou vibrantes désactivables | Le changement de coach est atomique. Un double clic ne consomme rien deux fois. Correction tracée, limites adaptées au format, aucune défaite automatique à zéro par défaut |
| FDM-06 | File locale persistante après FDM-05 et MOBILE-02. Indiquer les saisies en attente, synchronisées ou en conflit | Deux appareils divergent puis se reconnectent. Dédupliquer, présenter les conflits, préserver les signatures valides et refuser une écriture sur feuille clôturée. Signatures finales en ligne |
| FDM-07 / GAME-07 | Alimenter la feuille depuis les événements du moteur après ENGINE-02 et RULES-01 | Rejouer deux fois le même résultat. Une seule feuille et un seul effet métier. Vérifier l’invalidation, les forfaits et la correspondance domicile/extérieur |

**Invariants.** En amical, deux coachs distincts signent sans affecter l’équipe ou le classement. En coupe, conserver le roster d’inscription et appliquer le règlement de résurrection. En ligue, appliquer une seule fois les conséquences autorisées. Aucun changement de mode ne doit vider une saisie en cours.

### Moteur et jeu asynchrone

| Lot | Travail et dépendance | Preuve attendue |
|---|---|---|
| ENGINE-01 / GAME-00 | Inventorier commandes, décisions, état initial, dés et versions. Comparer les replays existants au serveur | Même état final et mêmes décisions sur deux lectures du même journal, avec pause sur une réaction adverse |
| ENGINE-02 / GAME-01 à 03 | Après ENGINE-01, traiter révisions, idempotence REST/WS, reprise multiappareil et compatibilité de version | Deux coachs utilisent leurs équipes. Coupure après envoi puis nouvelle tentative. Redéploiement pendant une relance. Aucun double jet, action perdue ou horloge réinitialisée |
| ENGINE-03 | Depuis ENGINE-01, exporter une partie anonymisée en scénario de régression | Reproduire un incident sans compte réel et conserver le test après correction |
| RULES-01 / GAME-04 | Comparer données Saison 3, errata, compendium, implémentation et tests par compétence. Requalifier les anciens écarts du registre | Matrice par règle avec preuve, état partiel et cas manquants. Couvrir Frénésie, Blitz avec sprint, soutiens, repoussés en chaîne, relance avant déviation et ordre armure/blessure |
| GAME-UX-01 | Afficher jets et probabilités cumulées du trajet selon les compétences et relances disponibles | Conserver les étapes choisies lors du ciblage. Animation case par case, arrêt au jet, reprise après résolution. Vérifier les probabilités par énumération et ne pas divulguer les futurs dés |
| GAME-UX-02 | Tester sur Android, iOS et ordinateur, y compris accélération graphique indisponible | Plateau et fosses accessibles sans débordement. Dés et choix lisibles. Reconnexion sans rejouer les animations anciennes. Message et solution de repli si rendu indisponible |
| ENGINE-04 | Après ENGINE-03, automatiser les matchs IA contre IA par race et version | Tableau des blocages, durées, turnovers et compétences déclenchées. Chaque anomalie doit pointer vers un exemple reproductible |

**Ouverture publique du PvP.** Exiger un match complet entre deux comptes de test, une interruption avec décision adverse, une reprise après mise à jour et un replay cohérent. Publier le périmètre des équipes et compétences qualifiées. Conserver les maillots sous le même flag que le jeu en ligne.

### Terminer les engagements du site

| Lot | Résultat vérifiable |
|---|---|
| COMP-01 / GROWTH-01 | Comparer l’XML à une coupe témoin, vérifier les identités, horaires, scores inversés et exemptions via le validateur NAF. Conserver le statut bêta jusque-là. Préparer ensuite le dossier de référencement, sans transmettre de résultats fictifs |
| ROSTER-01 / IMPORT-01 | Tester un aller-retour JSON avec les limites du format. Étendre au mode avancé puis étudier FUMBBL. Prévisualiser les champs ignorés et ne transférer aucune appartenance à une compétition |
| MOBILE-01 / I18N-01 | Vérifier installation, rotation, partage et accès aux outils sur appareils physiques. Contrôler les parcours FR/EN, y compris erreurs et formulaires. La parité des clés seule est insuffisante |
| OPS-01 | Mesurer les échecs de création, de sauvegarde, de reprise et de validation. Tester restauration et désactivation des flags. Reprendre les sujets ouverts de confidentialité, modération et exploitation des anciens sprints |

## P1 · S’entraîner et revenir jouer

Les outils pédagogiques réutilisent les règles du moteur et les données de référence en base. Les probabilités restent calculées par le moteur. Tout conseil doit expliquer ses hypothèses.

| Ordre | Lot | Première livraison utilisable |
|---|---|---|
| 1 | GAME-05 | Partie solo complète avec une équipe existante, plusieurs niveaux et reprise. L’IA passe par les mêmes commandes que le coach |
| 2 | ACADEMY-00 / GAME-06 | Format partagé pour position initiale, objectif, règles, séquence de dés et solution. Raccorder le tutoriel existant à un premier match guidé |
| 3 | ACADEMY-01 | École du blocage et calculateur de probabilités. Exercices sur soutiens, force, choix des dés, poussées et Blitz avec correction immédiate |
| 4 | ACADEMY-02 | Depuis le compendium, comparer une situation avec et sans compétence à dés identiques. Commencer par Blocage, Esquive, Tacle, Garde et Frénésie après validation de leurs règles |
| 5 | ACADEMY-03 / 04 | Puzzles à solutions multiples et éditeur de formations. Vérifier légalité, sauvegarde, reprise et compatibilité de format |
| 6 | ACADEMY-05 / 06 | Défi quotidien, badges et entraînement invité. Un visiteur termine un exercice sans compte et peut conserver sa progression à l’inscription |
| 7 | MATCH-01 | File publique et invitations privées. Proposer explicitement l’IA en cas d’attente, sans inscrire un match contre un bot au classement humain |

### Usages terrain et organisateurs

- **MOBILE-02** — avant FDM-06, rendre disponibles hors ligne le compendium et les rosters choisis. Tester le mode avion, la péremption des règles et la purge des données privées à la déconnexion.
- **STATS-01 / SOCIAL-01** — compléter profils, palmarès, carrières et badges existants. Séparer résultats amicaux, compétitifs, physiques et numériques. Vérifier le retrait d’une distinction et la confidentialité des soutiens.
- **DISCORD-01** — publier sur opt-in les rondes, rappels et résultats publics. Un événement rejoué ne génère pas deux messages. Prévoir des cartes partageables.
- **COMP-02 à 04** — qualifier les escouades, circuits et journées de tournoi. Prioriser pointage, corrections manuelles, tables, projection, calendrier et gel du règlement. Répéter une journée complète avant ouverture.
- **ART-01** — compléter les figurines Saison 3 d’après les positions du compendium. Vérifier les positions rares, la lisibilité des deux équipes, les couleurs et le rendu de secours avant chaque pack.

## P2 · Analyser et développer les communautés

| Lot | Dépendance et résultat |
|---|---|
| REPLAY-01 | Auditer les replays et spectateurs actuels. Ajouter des liens révocables et vérifier qu’une partie privée ne révèle ni données personnelles ni décisions cachées |
| REPLAY-02 | Après GAME-UX-01, expliquer les risques à chaque tour et distinguer une décision risquée d’un mauvais résultat de dés |
| REPLAY-03 / 04 | Après ENGINE-01 et ACADEMY-00, rejouer depuis une position isolée sans toucher au match d’origine. Proposer ensuite des exercices et conseils explicables |
| STATS-02 | Après ENGINE-04, publier séparément simulations et parties humaines avec effectif, version, période et traitement des nuls |
| HUB-01 / 02 | Page publique de club avec calendrier, classements, éditions et actualités, puis widget intégrable et sous-domaines. Respecter la visibilité des compétitions sources |
| SOCIAL-02 à 04 | Suivi de coachs et compétitions, annuaire des clubs et événements, galerie de figurines, signalement et modération |
| API-01 / VARIANT-01 à 02 | Documenter les données publiques et leurs limites. Auditer Sevens déjà présent par parcours avant Gutter Bowl et Dungeon Bowl |
| I18N-02 / MOBILE-03 | Après validation FR/EN, prioriser ES, DE, IT et PT selon l’usage. Mesurer l’intérêt des stores et tester les exercices hors ligne avant publication |
| GAME-08 / 09 | Cosmétiques sans avantage de jeu après validation des droits, inventaire et paiements. Prototype narratif optionnel après stabilisation du solo |
| CREATIVE-01 / 02 | Terrains imprimables et blasons originaux. Vérifier échelle d’impression et conditions de partage |

## Mesure et livraison

Pour chaque lot, conserver son identifiant dans la PR, les tests, le flag éventuel, la procédure de retour arrière et la preuve de recette. Utiliser des commits atomiques. Vérifier les migrations PostgreSQL et SQLite si le schéma évolue. Corriger la CI sans masquer de test. Attendre la fusion avant d’empiler un lot dépendant.

Mettre à jour la ligne du lot en distinguant **prévu**, **en cours**, **fusionné**, **en recette** et **public**. L’activation d’un flag en production est une étape distincte. Indiquer la PR, la date et les réserves restantes.

| Question | Indicateur à suivre |
|---|---|
| Les coachs arrivent-ils au bout d’une rencontre ? | Feuilles validées sur feuilles ouvertes, délai entre signatures, abandons par contexte |
| La reprise est-elle fiable ? | Reprises réussies sur tentatives, parties bloquées et écarts de replay par version |
| L’entraînement aide-t-il à progresser ? | Exercices terminés, taux de réussite au deuxième essai, passage au premier match |
| Les outils sont-ils adoptés ? | Coachs actifs à 30 jours, rétention J7/J30, compétitions avec une ronde terminée et fréquence d’utilisation mobile |

Établir une référence avant de fixer des objectifs chiffrés. Ne pas mélanger activité des bots et comportement humain.

## Références et historique

- [Contrat technique GAME-00 à 09](jeu-en-ligne-async-solo.md) · [Audit P0](../P0-AUDIT.md) · [Registre des compétences](follow-up-b01.md).
- [Sprints et travaux historiques](sprints/) · [Journal des sessions](sessions/) · [Backlog exploratoire](backlog/future-ideas.md) · [Suites OpenSpec](backlog/openspec-suites.md).
- [Roadmap v1](archive/v1.73/README.md) · [Roadmap v2 complète](https://github.com/Ryxeuf/fantasy-football-game/blob/b3b920bd19b460862296269968443cd8c8672ccc/docs/roadmap/phases.md). Les travaux Pro League, NFL Fantasy, économie et exploitation restent consultables dans ces archives.
- Repères concurrentiels à réévaluer avant chaque chantier concerné — [MetaBowl](https://metabowl.app/releases) pour l’apprentissage et la reprise, [TourPlay](https://tourplay.net) pour les organisateurs et [NAF](https://www.thenaf.net/tournaments/running-a-tournament/submit-results/) pour les exports.

## Lot D — RULES-01 et ENGINE-04

La [matrice S3](s3-audit.md) couvre 139 entrées du catalogue hors ligne. Pour 98, on trouve du code et au moins un test candidat. Pour 41, la recherche ne localise pas l’effet. Ces nombres ne mesurent pas la conformité. Refaire la comparaison sur la base de référence avant de clore la qualification. En priorité, vérifier Dans le Mille et Appuis Sûrs, puis [Bras Musclé](../../packages/game-engine/src/skills/skill-registry.ts#L574) dont le callback cible des distances de passe au lieu du lancer de coéquipier.

| Recette | Test ciblé |
|---|---|
| Second blocage de Frénésie | [frenzy](../../packages/game-engine/src/mechanics/frenzy.test.ts#L186) |
| Sprint du Blitz sans double paiement | [declared-blitz](../../packages/game-engine/src/actions/declared-blitz.test.ts#L53) |
| Soutien sans dépense de mouvement | [block-assists-no-pm](../../packages/game-engine/src/mechanics/block-assists-no-pm.test.ts#L14) |
| Chaîne et case de poursuite occupée | [push-resolution](../../packages/game-engine/src/resolution/push-resolution.test.ts#L148) |
| Relance avant déviation | [async-resolution](../../apps/server/src/services/async-resolution.test.ts#L117) |
| Armure puis blessure puis rebond | [dodge-resolution](../../packages/game-engine/src/resolution/dodge-resolution.test.ts#L178) |

La [campagne](s3-simulations.md) vérifie une rotation de 32 rencontres, sans prétendre mesurer l’équilibre. Au commit e1bc1ea70054930255cfb9759769690b95d33dd2, une poursuite superpose deux joueurs aux actions 175, 266 et 975 des graines [55](s3-cases/case-55.json), [56](s3-cases/case-56.json) et [61](s3-cases/case-61.json). Les fichiers conservent les entrées et incidents initiaux. Rejouer avec le même commit pour retrouver les incidents, puis sur la version corrigée pour vérifier leur disparition. Le paramètre --compare relance les entrées 0.32.0 sur le simulateur courant. Pour reproduire le défaut sur le commit initial, retirer --compare.

Depuis apps/server, avec la base configurée, exécuter les commandes suivantes. Ajouter --offline aux deux premières pour utiliser le catalogue du dépôt. Le mode strict renvoie un code non nul en cas d’incident. Utiliser un dossier neuf par campagne.

```sh
node --import tsx src/scripts/s3-audit.ts > /tmp/compendium-s3.md
node --import tsx src/scripts/s3-campaign.ts --seed 42 --out /tmp/ia-s3 --strict
for seed in 55 56 61; do
  node --import tsx src/scripts/s3-campaign.ts --strict --compare --replay "../../docs/roadmap/s3-cases/case-$seed.json" || exit 1
done
```

Aucun changement de schéma ni de flag. Pour revenir en arrière, annuler le commit de correction du moteur ou la PR entière selon le périmètre concerné.

## Lot E — MOBILE-02 et FDM-06

En recette · 1er janvier 2027 · mêmes accès que les feuilles de ligue, de coupe et amicales. Aucun nouveau flag ni changement de schéma.

- Depuis le compendium, télécharger le kit. Sur une équipe, choisir « Garder ce roster hors ligne ». Le kit contient les règles Saison 3 du compendium, leur version et la date du téléchargement. Un avertissement apparaît après sept jours. Relancer le téléchargement pour actualiser les copies.
- Sur une feuille ouverte avant le match, choisir « Préparer le kit hors ligne ». En mode avion, poursuivre la saisie des événements ou rouvrir l’adresse de la feuille pour accéder au formulaire autonome. Le kit ne remplace ni les horloges Live ni les étapes de gestion avant et après match.
- Revenir en ligne avec la feuille ouverte ou la rouvrir. Chaque événement conserve son identifiant et sa révision attendue. Une réponse perdue doit être rejouée une seule fois côté métier. Si un autre appareil a modifié la feuille, vérifier le journal puis écarter ou réessayer la saisie. Un doublon potentiel demande une confirmation distincte.
- Vérifier qu’une signature survenue entre-temps reste intacte, puis qu’une feuille clôturée refuse toute nouvelle saisie. Les signatures exigent une connexion et une file locale vide.
- La copie privée et la file résident dans le navigateur. Synchroniser avant de se déconnecter, de changer de compte ou d’effacer les données du site. La déconnexion retire les données privées et conserve le compendium public.

Recette automatisée sur DOM simulé et SQLite. À compléter sur Android, iOS et PostgreSQL, notamment pour le passage en mode avion après fermeture complète et les écritures concurrentes entre deux téléphones. Pour annuler le déploiement, laisser les files se vider puis retirer le client avant le contrôle serveur. Ne pas supprimer les données locales en attente.

## Lot F — FDM-07 et GAME-07

En recette · 1er janvier 2027 · accès via le flag existant `online_play`. Déployer les deux colonnes facultatives et l’index unique avant le serveur, puis le client.

- Dans une feuille vide de ligue, coupe ou amical, choisir « Remplir depuis une partie en ligne » puis coller le lien de jeu ou son identifiant. Les deux sélections et leurs propriétaires doivent correspondre à la rencontre. Les entraînements IA et les parties annulées sont exclus.
- Une partie active peut être détachée avant import. Une partie terminée est importée immédiatement. En ligue, un match déjà rattaché au calendrier peut ouvrir automatiquement la feuille à la fin de la partie. Le bouton d’actualisation permet de reprendre après une panne.
- Les statistiques du dernier état serveur alimentent le brouillon. Vérifier les touchdowns, passes réussies, interceptions, sorties, blessures et JDM. Ce relevé ne restitue pas la chronologie des tours. Le moteur ne relie pas systématiquement chaque sortie à sa victime dans les compteurs finaux. La blessure est alors conservée séparément de la sortie créditée. Une identité incertaine ou un score incohérent bloque l’import.
- Les signatures et la validation suivent le circuit habituel. Le lien unique conserve la provenance après correction ou invalidation. Pour une partie liée au calendrier, la feuille reprend le lien vers la rencontre et libère la place du match comptable, sans supprimer les tours de la partie jouée.
- Recette automatisée sur SQLite avec A à l’extérieur, double import, validation, réversion des PSP, feuille manuelle protégée, forfait en coupe et création automatique depuis le calendrier. Compléter la recette sur PostgreSQL avec deux requêtes simultanées et sur deux appareils.

Pour revenir en arrière, détacher les parties en attente puis retirer le client et les hooks serveur. Conserver les colonnes de provenance et les journaux importés.

## Lot G — ROSTER-01 et IMPORT-01

Le JSON v1 transporte les quantités par poste et le staff entre les modes simple et avancé, hors coupe et règlement de tournoi. Sélectionner le même roster, la même saison et le même format. Vérifier les écarts et les champs ignorés avant confirmation, puis contrôler le budget avant création.

Les stars, les PSP, les améliorations et les coups de pouce restent locaux. Une réduction d’effectif qui supprimerait un joueur amélioré bloque l’import. Les plafonds combinés de Gros Bras et de spécialistes et les places des stars sont vérifiés. Aucune inscription en ligue ou en coupe ne suit le fichier.

Recette complémentaire sur téléphone — partager un JSON, annuler puis confirmer son import, vérifier les limites en Sevens. Le format FUMBBL reste à étudier.

## Lot H — COMP-01 et GROWTH-01

Le créateur de la coupe et les administrateurs peuvent contrôler les résultats d’une coupe terminée ou archivée avant téléchargement. Le rapport sépare les erreurs bloquantes des exemptions, annulations et forfaits exclus. Déployer le serveur avant le web pour disposer des deux équipes et de l’indicateur de forfait validé.

L’export reste en bêta. Le [dossier NAF](naf-export.md) décrit le jeu témoin local, les limites et la validation externe à obtenir avant publication.

## Lot I — MOBILE-01 et I18N-01

Le menu reste ouvert en rotation sous 1 024 px. Il donne accès au kit hors ligne et à l’installation proposée par le navigateur, avec une aide manuelle en l’absence d’invite. Le partage JSON annulé ne télécharge rien. Si le partage échoue ou manque, le navigateur télécharge le fichier.

Les commandes et erreurs du menu et du kit suivent le choix FR/EN. Le compendium reste en français. Les libellés issus de la feuille gardent la langue de la copie. Actualiser le kit en ligne pour récupérer cette version avant de perdre la connexion.

### Recette restant à effectuer sur Android et iOS

Sur Chrome Android puis Safari iOS, noter appareil, version, langue, orientation et résultat de chaque étape. Répéter en français et en anglais.

1. Depuis le menu, installer ou suivre l’aide, puis lancer depuis l’écran d’accueil. Vérifier la disparition du bouton en mode autonome.
2. Ouvrir les outils, passer du portrait au paysage, faire défiler le menu et ouvrir le kit. Vérifier la lisibilité des tableaux et l’accès au dernier bouton.
3. Enregistrer une équipe et une feuille depuis l’application installée. En mode avion, rouvrir le kit, ajouter un événement, revenir en ligne et vérifier une seule synchronisation.
4. Partager une composition, annuler puis réessayer. Vérifier le fichier reçu et le téléchargement de secours sur un navigateur sans partage de fichiers.
5. Contrôler le message après refus du stockage et la reprise après rétablissement des permissions.

Le scénario Playwright `tests/e2e-ui/specs/mobile-kit.spec.ts` couvre la rotation et les deux langues sur navigateur. Il ne valide pas les dialogues système.

## Lot J — OPS-01

Le [guide d’exploitation](ops-01.md) couvre les résultats HTTP, la confidentialité des journaux, les changements de flags et l’exercice de restauration PostgreSQL. La modération des contenus et le contrôle de sauvegardes réelles restent des chantiers distincts.
