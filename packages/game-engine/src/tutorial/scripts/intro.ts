/**
 * Premier tutoriel : "Mon premier match".
 * Initie le debutant au plateau, au mouvement, au blocage et au touchdown.
 */
import type { TutorialScript } from '../types';

export const MON_PREMIER_MATCH: TutorialScript = {
  slug: 'mon-premier-match',
  titleFr: 'Mon premier match',
  titleEn: 'My first match',
  summaryFr:
    "Decouvrez les bases de Nuffle Arena : plateau, mouvement, blocage, passe et touchdown en moins de dix minutes.",
  summaryEn:
    'Learn the basics of Nuffle Arena: board, movement, blocking, passing and touchdowns in under ten minutes.',
  estimatedMinutes: 8,
  difficulty: 'beginner',
  nextSlugs: ['regles-allegees'],
  steps: [
    {
      id: 'welcome',
      titleFr: 'Bienvenue dans Nuffle Arena',
      titleEn: 'Welcome to Nuffle Arena',
      bodyFr:
        "Nuffle Arena est un jeu de football fantastique au tour par tour. Chaque equipe tente de marquer des touchdowns en franchissant la ligne d'en-but adverse. Ce tutoriel vous accompagne pas a pas, sans risquer de perdre votre equipe.",
      bodyEn:
        'Nuffle Arena is a turn-based fantasy football game. Each team tries to score touchdowns by crossing the opposing end zone. This tutorial guides you step by step, with no risk to your team.',
      action: 'info',
      imageKey: 'tutorial/welcome',
    },
    {
      id: 'board',
      titleFr: 'Le plateau 26 x 15',
      titleEn: 'The 26 x 15 pitch',
      bodyFr:
        "Le terrain mesure 26 cases de long pour 15 de large. Les deux zones bleues de chaque cote sont les en-but : y deposer le ballon avec un joueur debout marque un touchdown.",
      bodyEn:
        'The pitch is 26 squares long and 15 wide. The blue zones on each side are the end zones: taking the ball there with a standing player scores a touchdown.',
      action: 'info',
      highlights: [
        { kind: 'cell', cell: { x: 0, y: 7 } },
        { kind: 'cell', cell: { x: 25, y: 7 } },
      ],
      imageKey: 'tutorial/board',
    },
    {
      id: 'turn',
      titleFr: 'Le tour de jeu',
      titleEn: 'The turn',
      bodyFr:
        "Activez vos joueurs un par un. Le Blitz et la passe ont chacun leur propre limite par tour. Une esquive ratée sans relance entraîne une chute et un turnover. Tous les jets ratés ne mettent pas fin au tour.",
      bodyEn:
        "Activate your players one at a time. Blitz and Pass each have their own limit per turn. A failed dodge without a re-roll causes a fall and a turnover. Not every failed roll ends the turn.",
      action: 'info',
      tipFr: 'Astuce : commencez par les actions les plus sures pour eviter un turnover precoce.',
      tipEn: 'Tip: start with the safest actions to avoid an early turnover.',
    },
    {
      id: 'move',
      titleFr: 'Deplacer un joueur',
      titleEn: 'Move a player',
      bodyFr:
        "Selectionnez un joueur pour afficher ses cases de mouvement vertes. Chaque case coute 1 point de MA (Movement Allowance). Sortir de la zone de tacle d'un adversaire declenche un jet d'esquive.",
      bodyEn:
        "Select a player to reveal their green movement squares. Each square costs 1 MA (Movement Allowance). Leaving an opponent's tackle zone triggers a dodge roll.",
      action: 'move-player',
      highlights: [{ kind: 'hud', target: 'selected-player' }],
      imageKey: 'tutorial/move',
    },
    {
      id: 'block',
      titleFr: 'Bloquer un adversaire',
      titleEn: 'Block an opponent',
      bodyFr:
        "Comparez les forces en comptant les soutiens. À forces égales, lancez un dé. Avec plusieurs dés, le coach du joueur le plus fort choisit le résultat.",
      bodyEn:
        "Compare strength including assists. Equal strength gives one die. With multiple dice the stronger side chooses the result.",
      action: 'block-player',
      highlights: [{ kind: 'dice', target: 'block-dice' }],
      imageKey: 'tutorial/block',
      tipFr: 'Les dés de blocage ont six faces avec des symboles. Lis les résultats avant de choisir.',
      tipEn: 'Block dice have six faces with symbols. Read the results before choosing.',
    },
    {
      id: 'pickup',
      titleFr: 'Ramasser le ballon',
      titleEn: 'Pick up the ball',
      bodyFr:
        "Deplacez un joueur sur la case du ballon pour declencher un jet de ramassage base sur son AG. L'echec est un turnover, pensez a depenser une relance si besoin.",
      bodyEn:
        "Move a player onto the ball's square to trigger a pickup roll based on AG. A failure is a turnover; spend a re-roll if needed.",
      action: 'pickup-ball',
      highlights: [{ kind: 'info-panel', target: 'ball-carrier' }],
      imageKey: 'tutorial/pickup',
    },
    {
      id: 'pass',
      titleFr: 'Passer le ballon',
      titleEn: 'Pass the ball',
      bodyFr:
        "Une passe est une action speciale : un seul joueur peut la tenter par tour. Portee courte, longue ou tres longue, plus la distance est grande plus le jet est difficile.",
      bodyEn:
        'A pass is a special action: only one player per turn can attempt it. Range is short, long, or very long — the farther you throw, the harder the roll.',
      action: 'pass-ball',
      highlights: [{ kind: 'hud', target: 'pass-button' }],
      imageKey: 'tutorial/pass',
    },
    {
      id: 'touchdown',
      titleFr: 'Marquer un touchdown',
      titleEn: 'Score a touchdown',
      bodyFr:
        "Deposez un joueur debout avec le ballon dans l'en-but adverse pour marquer un touchdown. La partie repart ensuite sur un nouveau kickoff.",
      bodyEn:
        "Place a standing player carrying the ball in the opposing end zone to score a touchdown. The game then restarts with a new kickoff.",
      action: 'score-touchdown',
      highlights: [{ kind: 'cell', cell: { x: 25, y: 7 } }],
      imageKey: 'tutorial/touchdown',
    },
    {
      id: 'end-turn',
      titleFr: 'Terminer son tour',
      titleEn: 'End your turn',
      bodyFr:
        "Choisissez « Fin du tour » pour passer la main. Le nombre de tours par mi-temps dépend du format choisi.",
      bodyEn:
        "Choose End turn to hand over play. The number of turns per half depends on the match format.",
      action: 'end-turn',
      highlights: [{ kind: 'hud', target: 'end-turn-button' }],
      imageKey: 'tutorial/end-turn',
    },
    {
      id: 'next-steps',
      titleFr: 'Prochaines etapes',
      titleEn: 'Next steps',
      bodyFr:
        "Préparez vos titulaires et vérifiez le format choisi. Si l’entraînement est disponible, commencez au niveau facile.",
      bodyEn:
        'Check your starting lineup and match format. If training is available, start on Easy.',
      action: 'info',
    },
  ],
};
