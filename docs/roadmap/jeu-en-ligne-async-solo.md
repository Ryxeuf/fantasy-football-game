# Cap produit — Jeu en ligne asynchrone, solo et cosmétiques

> Pour les statuts et l’ordre de réalisation, consulter la [roadmap v3](phases.md). Ce document conserve le contrat technique et les identifiants GAME-00 à GAME-09.

> Décision produit du 24 décembre 2026. **Statut : plan approuvé dans son orientation, aucune fonctionnalité déclarée livrée par ce document.** Point de référence technique : main à `42c59a97792041824576068f12f4b58e1c569503`.
>
> Ce cap précise et repriorise les lots R.E et R.B du [Sprint R](sprints/SPRINT-R-international-monetization-mobile.md). Il n'annule ni les fonctionnalités de gestion de compétitions existantes, ni la maintenance de leurs règles.

## 1. Vision et priorités

Nuffle Arena doit devenir, en plus de son rôle de gestion des équipes et compétitions de football fantastique, un espace où les coachs **jouent réellement leurs matchs avec les équipes qu'ils ont créées sur le site**.

1. **Priorité absolue : PvP asynchrone.** Deux comptes, deux équipes réellement créées sur le site, un match persistant. Chacun joue et répond aux décisions quand il est disponible ; aucune présence simultanée requise. Plusieurs matchs peuvent être ouverts en parallèle, sur ordinateur ou mobile.
2. **Solo contre l'IA.** Un coach doit pouvoir jouer un match complet, reprendre sa partie et rencontrer un adversaire crédible, utilisant le même moteur de règles que le PvP. L'IA progresse par des scénarios de référence et du self-play hors ligne ; pas de frais de LLM à chaque action.
3. **Tutoriel interactif gratuit.** Apprendre les règles en pratiquant sur le vrai plateau, progresser par leçons courtes, puis jouer un premier match guidé. C'est un levier d'acquisition et d'autonomie des nouveaux coachs, pas une simple page d'aide.
4. **Mode histoire (extension envisageable).** Campagne originale Nuffle Arena contre l'IA avec progression, missions et défis. Il réutilise le moteur, les leçons et les personnages/visuels dont Nuffle Arena dispose des droits ; il n'est pas requis pour sortir le PvP.
5. **Microtransactions cosmétiques.** La personnalisation finance le projet, jamais les résultats des matchs. Préparer la couche d'inventaire et de rendu tôt, puis activer une vente à prix explicite uniquement après validation du jeu, des droits et du système de paiement.

Le temps réel reste une option existante à préserver, pas le prochain objectif. Ni création automatique de nouvelle compétition, ni refonte globale de la gestion des rosters, ni migration de framework, ni reconstruction de la Pro League, ni application concurrente à part. Le moteur, les comptes, les équipements et la DB du site restent le socle commun. La priorité s'applique à la nouvelle verticale « Jouer », sans reporter les correctifs critiques du site.

## 2. État de départ et enseignements Phone-Bowl

Le benchmark du site public [Phone-Bowl](https://www.phone-bowl.com/) réalisé le 23 décembre 2026 a examiné le client compilé `main.dart.js` (release immuable `45a0fcb70b5c1ddeccc30d52`, 4 464 567 octets, SHA-256 `469763abe83470d242fae8822a51ce7120f0117402accabe004609e6998d10f8`), les manifests et une partie solo jusqu'au coup d'envoi. Le serveur et les sources Dart originales n'ont pas été obtenus ; aucun match online complet à deux clients n'a été exécuté. L'analyse n'est pas une validation des règles du jeu tiers. Aucun code, sprite, terrain, texte narratif, son ou autre asset de Phone-Bowl ne doit entrer dans le repo ni être réutilisé comme tel.

Les observations utiles sont architecturales : séparation UI/règles et frames d'animation ; suspension d'une procédure lorsqu'un choix est requis ; reprise depuis un snapshot et une trace des dés et des décisions connues ; nouveau choix possible au cours d'une même activation ; révisions, état complet et resynchronisation en cas de delta incompatible. L'écran propose le jeu solo, local et online, l'édition de roster, des formats variés et des options d'entraînement. Les modes et visuels ne sont pas un modèle à reproduire à l'identique. Le moteur Nuffle Arena doit rester une implémentation et une expérience indépendantes ; utiliser uniquement règles/données/identité et contenu autorisés.

| Domaine | Briques existantes repérées sur main | Écart à combler |
|---|---|---|
| Moteur TypeScript | [ADR résolution P0](../engine-resolution-p0.md), [runner](../../packages/game-engine/src/resolution/command-runner.ts), contrats, adaptateurs esquive et blocage v1 à v4 | Raccorder le runner et qualifier chaque action/interaction dans le flux réel ; l'existence de tests ne certifie pas la conformité exhaustive. |
| Serveur online | [processMove](../../apps/server/src/services/move-processor.ts), [actions socket](../../apps/server/src/game-actions.ts), [resync](../../apps/server/src/game-resync.ts), REST et Socket.IO | Idempotence, révision, transaction, acteur décisionnaire, persistance de la résolution. |
| Async | [service async-match](../../apps/server/src/services/async-match.ts), mode et délai en DB, [liste async](../../apps/web/app/me/matches/async/page.tsx) | Un vrai parcours invitation → sélection des équipes → match complet → reprise → fin ; délai et décisions adverses fiables. |
| IA | [audit historique IA](../ai-audit-2026-05-19.md), [IA game-engine](../../packages/game-engine/src/ai/index.ts), [boucle serveur](../../apps/server/src/services/ai-loop.ts), sim-engine Pro League | Refaire une baseline actuelle (l'audit de mai est ancien), couvrir toutes les phases/décisions, améliorer tactique et tests par seed. |
| Tutoriel | [scripts et moteur](../../packages/game-engine/src/tutorial/index.ts), [première leçon](../../packages/game-engine/src/tutorial/scripts/intro.ts), [routes completion](../../apps/server/src/routes/tutorial.ts) | Examiner ce qui est exposé au coach, valider les explications par profil de règles, connecter sur le vrai plateau et progression. |
| Boutique | [spec shop](../../openspec/specs/shop/spec.md), [spec dés](../../openspec/specs/dice-themes/spec.md), [spec Couronnes](../../openspec/specs/crowns/spec.md), [skins terrain](../../packages/ui/src/board/terrain-skins.ts) | Normaliser les acquisitions et préférences, créer catégories cosmétiques, concevoir séparément les paiements en euros. |
| Règles et rosters | [schéma Prisma](../../prisma/schema.prisma), [errata 9 décembre](../errata-2026-12-09.md), specs de rosters, feuilles de ligue et de coupe | Snapshot canonique issu de la base, versions figées et projection post-match compatible avec les modes existants. |

Constats de risque par lecture de code, à reproduire avant de corriger :
- Dans `processMove`, le coach est vérifié contre `gameState.currentPlayer` et le moteur est appelé directement par `applyMove`. Une intervention du coach adverse pendant le tour de l'autre nécessite un état décisionnaire distinct.
- Le serveur lit l'historique, calcule le numéro du prochain Turn puis écrit Turn et Match séparément ; le modèle Turn lu ne déclare pas de contrainte unique sur matchId/number. Des requêtes simultanées, des coupures ou un cron peuvent se concurrencer.
- Le [fallback WebSocket → HTTP](../../apps/web/app/play/%5Bid%5D/hooks/submitMoveWithFallback.ts) retente après timeout. Sans reçu idempotent et révision commune, un ACK perdu peut entraîner un deuxième traitement.
- L'expiration et l'IA possèdent encore des chemins directs vers applyMove. La reprise et les états client examinés n'exposent pas de contrat monotone de révision. La page async déclare également seed dans son type client : vérifier la projection réelle et ne jamais exposer de graine future exploitable.
- L'échéance existante est recalculée après chaque coup ; clarifier la différence entre « un tour entier », « une action » et « une décision ». Ne pas supposer que le joueur actif et le coach dont on attend une réponse partagent le même délai.

Ces risques sont des hypothèses de non-régression à qualifier sur main au démarrage du lot, pas des incidents reproduits ni des résultats CI. L'analyse précédente ne justifie pas de repartir de zéro : le runner strict de Nuffle Arena a déjà le contrat de journal/versions/décision/rejeu nécessaire.

## 3. Contrat du MVP async

### Parcours du coach

- Depuis « Jouer », inviter un adversaire authentifié (lien ou invitation persistante), sélectionner une de ses équipes existantes et annoncer le format, le profil de règles, la politique de match (amical ou compétition) et le délai. L'adversaire accepte et choisit sa propre équipe éligible.
- Avant engagement : vérifier côté serveur propriété, disponibilité, compatibilité, joueurs et paramètres. Refuser les équipes indisponibles ou les rosters incompatibles avec une explication ; pas de création implicite à partir d'un roster de démonstration.
- Préparation interactive (tirage, placement, choix pré-match applicables), alternance de tours, activation par activation. Aucun navigateur n'a besoin de rester ouvert. L'interface distingue « à toi de jouer », « ta décision est attendue », « attente de l'adversaire », « en cours de résolution », « terminé ».
- Un coach peut jouer **tout son tour**, jusqu'à une décision légitime de l'autre coach. La commande se suspend et la décision précise est persistée. L'autre coach reçoit une notification, ouvre le match et répond ; le premier reprend. Une réponse de réaction ne lui transfère pas automatiquement le tour.
- Informer sur les délais, l'historique du match et les faits nouveaux depuis la dernière visite ; notifications in-app puis e-mail/push réutilisant les mécanismes existants, selon préférences, avec deep link et déduplication. Pas de spam pour chaque animation ou chaque pas de reprise.
- Support de plusieurs matchs simultanés d'un coach. Un match amical utilise une copie figée, sans blessure permanente ni PSP/trésorerie affectant le roster réel par défaut. Pour les matchs qui font évoluer une équipe en compétition, interdire les engagements concurrents incompatibles, ou définir explicitement leur politique ; ne jamais dépendre de l'ordre des connexions.
- Fin complète d'un match : résultat, historique/replay, état terminal et reprise après déconnexion. Les ligues/coupes peuvent ensuite déclencher leur propre séquence de validation et d'après-match une seule fois.

### Révision, reprise et choix

Un seul service serveur de commande pour API REST, Socket.IO en option, IA et échéances. Les clients envoient une **intention**, jamais un état calculé ni des dés. Enveloppe proposée : matchId, requestId (stable sur retry), expectedRevision, action ou decisionId + optionId. Identité issue de l'auth ; valider avec les schémas du projet. Dans une transaction courte, vérifier révision et acteur, journaliser le reçu, état/résolution/pas et révision, puis diffuser/appliquer les effets secondaires après commit. Faire du verrouillage/CAS Postgres un choix mesuré ; tester aussi deux instances serveur, pas seulement les mocks SQLite.

Distinguer :
- équipe active (initiative du tour), coach décisionnaire (seul habilité à répondre), acteur de la requête, statut du match ;
- état publié du match, contexte de résolution (serveur uniquement), événement de présentation, reçu de commande ;
- version du schéma, version du moteur/procédure, profil de règles (édition, errata, format, règlement de compétition), version de scénario.

La DB est source de vérité pour le roster et les référentiels. Figer les deux snapshots **au démarrage** avec les données spécifiques de ligue/coupe (dont overrides du commissaire, compétences, blessures, caractéristiques, équipes et règles approuvées). Ne pas relire les données métier éditables à chaque coup. Geler les versions pour les matchs commencés ; migration additive et reprise des anciens matchs/legacy sans altérer rétroactivement leurs résultats. Ne jamais divulguer les futurs tirages ; distinguer RNG injectable de test, journal de jets réalisés et RNG serveur non prédictible.

Les snapshots complets versionnés suffisent pour la première bêta async ; deltas uniquement sur besoin démontré. Le client ignore les états périmés et se resynchronise après un trou ou un refresh. Le runner rejoue un préfixe de décision avec les mêmes dés et n'applique que les effets nouveaux. Une animation ou un clic doublé ne modifie pas le moteur.

### Échéances et confort asynchrone

Proposition initiale à confirmer : 24 h par fenêtre de jeu, configurable avant la création (réutiliser la borne existante 1–168 h si compatible). **Ne pas réinitialiser indéfiniment le délai à chaque déplacement.** Définir un budget par tour et une fenêtre distincte pour les décisions adverses, en suspendant/reprenant le budget du coach actif selon une politique explicite. Pour chaque décision : option volontaire explicite, choix obligatoire, échéance, option par défaut autorisée seulement si justifiée par les règles/politique acceptée. Ne jamais auto-répondre par un choix arbitraire ou passer un tour en ignorant une séquence bloquante. Prévoir des préférences de réactions facultatives (opt-in transparent, réversibles, sans contournement des règles), dans un second lot. Afficher l'échéance absolue et le reste du temps, protéger le cron contre les courses avec une réponse humaine, tester les déconnexions, fuseaux horaires et échéances en cours de maintenance.

## 4. IA : adversaire solo, pas un deuxième moteur

Le coach IA implémente le même contrat de commande et de décision ; son identité est distincte, ses options sont uniquement les options effectivement légales de la version de match. Il ne voit ni la graine serveur ni les jets futurs, n'a pas d'avantage de règles ou de fortune et ne prend pas les décisions humaines. Reprise, matchmaking/creation, roster et résultat suivent le même chemin transactionnel. Le mode entraînement utilise des copies, gratuites et sans conséquence sur l'équipe originale.

Ordre de travail :
1. Audit et baseline du moteur actuel : couverture des phases pré-match/activation/réactions/fin de tour/match, tests de parties complètes, invalid commands, softlocks, garde-fous existants ; noter les progrès depuis mai 2026 et ne pas réimplémenter ceux acquis.
2. Un agent tactique déterministe en tests, capable de finir des parties. Peupler les décisions légales, stratégie de placement, gestion du ballon, soutien, défense et relances. Mesurer les temps, plafonner calcul et commandes ; en cas d'erreur, reprendre la partie, ne pas inventer une action.
3. Heuristiques de risque et connaissance des compétences : probas de réussite, turnovers, relances et valeur attendue, plan de tour cohérent (sécuriser ballon, protéger porteur, créer opportunités, marquer), choix adaptés aux profils d'équipe. Exploiter les tactiques et profils existants quand compatibles avec le moteur du plateau.
4. Difficultés : débutant explicable avec conseils facultatifs, normal et expert avec recherche bornée. Comparer les résultats contre la précédente version de l'IA sur plusieurs équipes et seeds ; pas de bénéfice obtenu en modifiant les dés ou en changeant les règles.
5. Self-play offline et tuning reproductible, seeds fixes et holdout distinct. Capturer taux de terminaison, violations/softlocks, scores/TD, turnovers, relances, temps p95 et comparaison de force ; promouvoir une version seulement après non-régression sur règles et qualité. Approches plus coûteuses (lookahead top-K, MCTS si besoin) après mesures, pas de nouveau framework d'agents ni d'appel LLM par coup.

Le simulateur Pro League (`sim-engine`) est une source éventuelle d'idées/heuristiques et d'infrastructure de benchmark, pas un moteur de règles concurrent à lancer pour les matchs réels. La question d'une convergence se tranche par des tests différentiels et un OpenSpec séparé, sans perturber la Pro League gelée.

## 5. Tutoriel (gratuit, interactif, prioritaire après le socle)

Réutiliser les scripts existants, le suivi de completion et les composants du plateau. Vérifier chaque énoncé selon le profil de règles autorisé, notamment la différence entre format abrégé et édition, les limites d'action et les causes réelles de turnover ; ne pas recopier des passages des livres de règles tiers. Le tutoriel produit de petits états de jeu versionnés, déterministes, rejouables et originaux ; il n'applique aucune blessure, récompense de match ou progression au roster réel. Les dés peuvent être scénarisés **uniquement dans les leçons annoncées comme telles**, jamais dans le PvP ou le solo normal.

| Module | Compétence à acquérir |
|---|---|
| T1 — Prendre le terrain | Reconnaître cases/en-but, sélectionner un joueur, lire ses caractéristiques, se déplacer et terminer un tour. |
| T2 — Gérer le risque | Zones de tacle, déplacement risqué, esquive, conséquence d'un échec, relances et ordre des actions. |
| T3 — Bloquer | Force, soutiens, choix des dés, poussée/poursuite, armure/blessure ; interaction adverse simple. |
| T4 — Jouer le ballon | Ramassage, transmission, passe/réception et marquer, reprise du jeu. |
| T5 — Préparer un match | Choix du roster réel, phases de préparation et placement, règles de format ; stratégies simples. |
| T6 — Premier match complet guidé | Adversaire IA débutant, conseils contextuels désactivables, débrief et invitation à jouer contre un humain. |
| T7+ — Apprendre en profondeur | Scénarios de compétences/traits, choix réactifs, stratégies et profils d'édition/format. |

Indications visuelles sur le plateau, zone cliquable, mise en évidence des choix permis, explication du résultat, aide au bon moment ; autoriser refaire une leçon, la quitter et la reprendre. Progression par leçon, accessible même sans achats. Rejouer des scénarios validés par tests via le moteur réel ; un clic « terminé » client ne doit jamais être source d'une récompense monétaire. Mesurer le taux de complétion, départs par étape, première partie solo/async et résolution des erreurs. Conserver l'UI Nuffle Arena originale, responsive et lisible ; disponibilité mobile et desktop.

## 6. Mode histoire (option après solo stable)

Campagne originale à développer progressivement : le coach crée/choisit une équipe de campagne, participe à des rencontres et défis contre des adversaires IA distincts, franchit des chapitres avec des objectifs facultatifs, débloque des éléments narratifs ou cosmétiques et retrouve sa progression. Les scénarios réutilisent les mêmes règles et le système de leçons (missions à objectif, situation initiale, dialogues courts, conditions de réussite, état sauvegardé). La campagne dispose d'une progression **isolée des équipes compétitives** ; elle n'accorde aucun avantage en ligue/coupe. Scénarios, texte, personnages, lieux et visuels originaux/autorisé. Pas de reproduction d'une campagne existante ni de mode histoire payant nécessaire à l'apprentissage. Commencer par un chapitre testable et un match scénarisé, mesurer l'intérêt avant de produire d'autres contenus.

## 7. Personnalisation et microtransactions (cosmétiques uniquement)

La boutique existante `/me/shop` et les thèmes de dés constituent le premier produit à étendre plutôt qu'un nouveau système de boutique. Prévoir un catalogue base d'abord, un registre de rendu partagé, un inventaire de droits d'équipement, des catégories derrière flags et un défaut gratuit. Le placement, les zones interactives, les symboles de dés et la lisibilité doivent rester identiques en termes fonctionnels pour les coachs gratuits/payants. Choix de rendu indépendant du matchState et des jets. Les préférences sont modifiables sans affecter l'état métier ; un adversaire peut neutraliser les visuels gênants.

| Ordre | Produit cosmétique envisageable |
|---|---|
| 1 | Thèmes de dés — prolonger le catalogue et les achats existants en Couronnes ; premières offres premium originales. |
| 2 | Plateaux/terrains, effets visuels sobres (aucune dissimulation de cases, interface accessible), bannières et couleurs. |
| 3 | Tenues/skins de figurines, emblèmes/avatar de coach, effets de touchdown ou célébrations optionnelles. |
| 4 | Packs assortis ou éditions de soutien ; campagne avec récompenses cosmétiques non pay-to-win. |

**Garde-fous produit non négociables** : pas de pay-to-win, pas d'achat de caractéristiques, compétences, relances, monnaie de roster, meilleures chances ou décisions, places compétitives ou déblocage des règles. Pas de loot boxes payantes, prix obscurcis, tirages aléatoires payants, pression artificielle ou achat automatique. Aperçu avant achat, prix réel explicite, confirmation, historique, droit d'équipement vérifié par serveur, achat non obligatoire et défaut gratuit. L'essentiel du jeu async/solo/tutoriel reste accessible gratuitement.

**Proposition de lancement** : vendre directement des articles identifiables pour un montant en euros, via paiement hébergé par un prestataire (à choisir au moment du lot). Préserver le wallet de Couronnes existant et ses gains par participation ; ne pas créer de seconde monnaie de jeu. Ne pas vendre de Couronnes ni rendre les achats transférables/convertibles en cash, notamment pour éviter tout lien avec les anciennes fonctions de pronostics/Pro League. Si une voie alternative en Couronnes existe pour certains articles, préciser les deux prix et l'équivalence avant achat, sans double débit. Pas de paiement intégré ni de vente ouverte à cette étape documentaire.

Architecture future minimale :
- prix et devise contrôlés côté serveur, version du catalogue, commande/panier identifié, prestataire et statut persistés, identifiant de session/événement paiement unique ;
- statuts pending/confirmé/échoué/annulé/remboursé en machine à états, signature du webhook vérifiée, transaction atomique d'attribution unique du droit après confirmation serveur, aucune confiance dans le redirect client ; gestion des événements en double et désordonnés ;
- inventaire idempotent, séparation catalogue/visuel/possession, gestion d'un paiement confirmé après timeout, refus d'achat déjà possédé, remboursement et retrait explicites sans révoquer arbitrairement un droit acquis, journal support/admin ; préserver les droits des achats en Couronnes existants ;
- tests en sandbox du prestataire uniquement avant activation réelle : retry, confirmation tardive, double webhook, remboursement, achat concurrent, flags off, identité, prix serveur, non-possédé équipé, défaut gratuit, invariants d'absence d'effet métier ;
- flags indépendants de `online_play`, `dice_themes` et `crowns`. Aucun paiement réel avant les revues nécessaires (droits des marques/règles/visuels, conditions de vente et de remboursement, fiscalité, protection des données, règles des app stores le cas échéant) et contrôle qualité. Ces points sont des prérequis, pas une validation juridique ou un choix de prix.

## 8. Lots ordonnés — backlog de réalisation

Les identifiants sont stables et les cases restent non cochées jusqu'à validation effective. Démarrer chaque lot non trivial par un proposal/design/specs/tasks OpenSpec selon CLAUDE.md ; une branche par lot et PR courte ; architecture et tests déterministes ; mise en production sous flags ; sync + archive après merge. Le scope de ce document est la planification, pas l'activation d'un mode. Aucun calendrier fictif ni promesse de mise en production.

| ID | Priorité | Travail | Acceptation |
|---|---|---|---|
| GAME-00 | P0 | Caractérisation du flux réel async, roster, runner, décisions et simulations IA. Vérifier flags, profils et limites existantes ; reproduire les risques de l'audit. | Tests reproduisant les cas bloquants, inventaire des chemins de mutation, stratégie de migration additive sans casser legacy. |
| GAME-01 | P0 | Service de commandes commun, idempotence REST/WS, révisions et transaction (incluant expiration/IA ou adaptateurs transitoires sûrs). | ACK perdu + retry = un seul effet ; commandes simultanées = une acceptée ; rollback/restart et resync corrects ; anciennes parties préservées. |
| GAME-02 | P0 | Intégrer le runner interruptible en jeu réel, réaction adverse persistée et reprise. Esquive, blocage v1 puis v2–v4 selon couverture ; traiter explicitement unsupported sans second tirage. | Deux comptes, réponse adverse correcte, mauvais acteur/refus/réponse obsolète, rechargement, même trace des dés, UI lisible. |
| GAME-03 | P0 | Roster DB, parcours d'invitation et acceptation, préparation, match amical async complet, plusieurs matchs, politique des délais et notifications. | Deux coachs utilisent leurs équipes existantes, ne sont jamais connectés simultanément pendant le scénario E2E, jouent jusqu'au résultat ; roster original d'amical inchangé ; reprise après arrêt serveur. |
| GAME-04 | P1 | Qualifier et compléter procédures/règles de formats et versions supportées, sécuriser reprises, rejouabilité et ergonomie mobile. | Matrice de conformité fondée sur références autorisées, aucun scénario hors périmètre annoncé comme supporté, replay fiable, périmètre de bêta explicitement publié. |
| GAME-05 | P1 | Solo IA complet sur roster existant, agent de décision, difficultés, suite de benchmarks/self-play reproductibles. | Partie complète contre IA sans softlock ; IA n'utilise que commandes légales, pas de prédiction des dés ; amélioration mesurée et non-régression des règles. |
| GAME-06 | P1 | Tutoriel interactif gratuit : T1→T6, progression et scénario premier match contre IA. Peut avancer en parallèle de GAME-05 une fois GAME-03 stable. | Leçons testées sans effets permanents, reprise, règles correctes, nouveau joueur peut finir le tutoriel et une partie. |
| GAME-07 | P1/P2 | Intégration ligue/coupe : snapshot de roster spécifique, feuille de match, validation et post-match, résultat/replay, classement idempotent. | Cohérence DB, feuille de match, roster de compétition et espace équipe ; résultat/PSP/blessures/trésorerie/points appliqués une seule fois selon règlement, jamais pour un amical. |
| GAME-08 | P2 | Catégories cosmétiques, catalogue, inventaire et préférence/rendu ; préserver thèmes de dés/Couronnes ; pilote de vente directe derrière flags et sandbox. | Droit d'équipement et réversibilité, historique, tests d'achat et remboursement en sandbox ; aucun effet sur le moteur ; prérequis de vente validés avant activation. |
| GAME-09 | P2 (option) | Prototype d'un chapitre histoire original avec match et défi IA et progression séparée. | Chapitre rejouable, sauvegarde/reprise, aucun effet compétition ; décision de poursuite fondée sur l'intérêt. |

**Premier chantier concret : GAME-00 puis GAME-01.** Ne pas commencer par les paiements, une refonte graphique générale, une nouvelle IA ou du contenu narratif avant que la boucle async puisse être fiabilisée. Les concepts de skins et de tutoriel peuvent être conçus en amont ; le moteur et l'expérience jouable sont le préalable à une vente crédible.

## 9. Portes de validation et mesure

- **Sortie alpha interne :** partie complète de deux comptes avec équipes du site, test d'alternance de connexions et au moins un choix adverse ; reconstruction déterministe après restart ; aucun doublon de commande ; expiration concurrente contrôlée ; CI verte et E2E reproductible.
- **Sortie bêta privée :** parties répétées avec plusieurs rosters/versions autorisés et plusieurs matchs actifs par coach ; délais/notifications compréhensibles, aucun softlock connu dans le périmètre ; IA solo et tutoriel accessibles avec flags ; mesures et retour utilisateur. Le nombre de matchs seuil sera fixé selon la cohorte (Sprint R proposait 50+ matchs async terminés ; objectif, non preuve).
- **Intégration compétitive :** finalisation idempotente et cohérence avec feuilles de match/rosters/règlements de la DB ; compatibilité physique/offline ; gestion des forfaits et délais explicitement décidée.
- **Avant paiement réel :** expérience suffisamment stable, droits et conditions vérifiés, catalogue original, prix/transactions/inventaire testés en sandbox, support/remboursement documentés, mise en vente opt-in ; aucune fonctionnalité fondamentale derrière paiement.

Mesurer : délai p95 de commande hors réseau/à l'usage, erreurs et conflits de révision, décisions pendantes longues, resync, taux de parties finies/abandonnées et durée sur plusieurs jours, couverture de règles par profil, qualité/coût de l'IA, progression tutoriel et conversion vers solo/async, inventaire/achats confirmés et incidents de paiement. Pas de seuils chiffrés présentés comme des mesures ; définir les budgets après benchmark. Les tests de référence vérifient les invariants au-delà des écrans : une transition par requestId, tirage stable au rejeu, révision monotone, bon coach, effets post-match une seule fois et cosmétiques sans incidence mécanique.

## 10. Décisions restant ouvertes

- Politique exacte des délais de réaction et des décisions automatiques ; format/édition pilote en fonction de la meilleure couverture constatée ; séquence précise pour les ligues et coupes.
- Niveaux de difficulté, rythme de la campagne et liste exacte des articles/packs ; choisir uniquement après les premières mesures et retours.
- Prix réels, prestataire, éventuelles offres alternatives en Couronnes, droits d'usage et modalités de vente. Ne rien activer avant validation explicite.

Ce plan remplace les anciennes priorités « monétisation avant PvP async » pour cette verticale. Il ne modifie pas les specs vivantes existantes : les changements contractuels seront spécifiés et synchronisés par OpenSpec à chaque livraison.


## Priorité des prochains packs de figurines

Décision du 26 décembre 2026 : après la validation du plateau V2 et du pilote humain, développer **d'abord les Skavens, puis les Gobelins**. Les autres rosters conservent leurs pions de secours jusqu'à la disponibilité de leurs propres atlas. Ces packs ne sont pas déclarés livrés par cette feuille de route.

Chaque pack doit disposer de figurines originales par poste éligible, d'un socle et d'un cartouche dynamiques (nom et numéro), de masques de textiles/armures indépendants du reste de la figurine, d'états à terre/sonné, d'un repli si un atlas manque et d'un aperçu des couleurs dans l'éditeur d'équipe. Vérifier les rosters et postes de la base de données pour chaque ruleset avant de produire les atlas. Valider le rendu en match miroir et en PvP asynchrone, au zoom normal et agrandi, sur téléphone et desktop. Aucun achat ni avantage de jeu n'est introduit par ce lot.
