# Plan P1-03 de résolution de la poussée et de la poursuite

Le blocage opt-in `block-v2` déroule le choix du dé, la poussée et la poursuite dans le même journal. Les reprises `block-v1` utilisent encore le parcours simple. Le moteur existant reste le point d’entrée des matchs actifs.

1. Caractériser la reprise de la direction puis de la poursuite, le changement de coach, les chaînes arrêtées et les actions d’une Frénésie. Ajouter des scénarios pour Glissade Contrôlée et Stabilité, sur le défenseur direct et en chaîne.
2. Ouvrir la décision au point où le résultat de blocage implique une poussée. Proposer des cases libres adjacentes pour Glissade Contrôlée. Appliquer le déplacement en réutilisant `applyChainPush` et distinguer un joueur déplacé d’un joueur resté sur sa case.
3. Continuer la résolution du blocage après chaque choix. La poursuite facultative est proposée à l’attaquant. Frénésie suit automatiquement quand le déplacement est possible et résout au plus un second blocage. Les blessures et les jets restent journalisés.
4. Vérifier la parité sur les transitions communes, l’intégrité après plusieurs sauvegardes JSON et les anciens contextes `block-v1`. Ouvrir la PR après les tests et la revue.

Le parcours opt-in réserve au moteur historique les déclarations de Frénésie contre un joueur qui possède Délestage. Le lot P1-04 traite ce choix de réaction. Une blessure dans une poussée en chaîne utilise le choix d’apothicaire existant dans le rejeu lorsqu’un autre jet d’armure ou blocage doit suivre. Le lot P1-05 couvre le parcours général des blessures et ses effets durables.

Références de l’éditeur pour les interactions touchées. La Saison 3 distingue le refus de Stabilité d’une poussée effective pour Arracher le Ballon et limite l’inhibition de Glissade Contrôlée par Projection à la cible directe. [FAQ Saison 3, p. 3–4](https://assets.warhammer-community.com/eng_20-05_blood_bowl_faq_errata-gytvlserev-ngihd3chox.pdf) · [FAQ Saison 2, p. 6](https://assets.warhammer-community.com/eng_29-05_blood_bowl_faq_errata-s5alrome7m-3ic3dmiws6.pdf#page=6)
