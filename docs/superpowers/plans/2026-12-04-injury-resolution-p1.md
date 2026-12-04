# Plan P1-05 des blessures rejouables

Le blocage opt-in `block-v4` intègre les portes de décision de l’apothicaire au journal du blocage. Les sauvegardes `block-v1` à `block-v3` reprennent avec leur procédure d’origine.

1. Vérifier I01 sur un KO et une blessure grave. Le coach du joueur peut utiliser l’apothicaire, puis choisir un des deux résultats si un jet de gravité a été relancé. Rejouer ces choix sans nouveau jet ni nouvelle consommation du compteur. Un KO soigné sur le terrain devient Sonné à sa position. Une blessure de gravité supérieure à Blessé reste en case Blessés.
2. Vérifier I02 dans chaque édition. En Saison 2, journaliser le jet de gravité et l’éventuel apothicaire avant la régénération. En Saison 3, tenter la régénération avant le jet de gravité. Un KO ne déclenche pas la régénération. Traiter les deux blessés d’un résultat Les Deux Plaqués séparément, dans l’ordre des jets.
3. Émettre un événement `lasting-injury-finalized` à la fin de la résolution pour les conséquences durables, après toute annulation ou modification par un soin. Utiliser une identité stable et conserver ce contrat sans écriture de ligue pendant un rejeu.
4. Vérifier les règles d’édition, les reprises JSON, les ressources et les tours successifs. Passer les tests du moteur, les vérifications TypeScript et la revue avant la PR.

[Règles Saison 2 sur l’apothicaire](https://blood-bowl.leevigraham.com/rule-book#62) · [Règles Saison 3 sur les blessures et l’apothicaire](https://bloodbowlbase.ru/bb2025/core_rules/the_game_of_blood_bowl/#casualty-rolls) · [Régénération Saison 3](https://bloodbowlbase.ru/bb2025/core_rules/skills_and_traits/#regeneration-passive)
