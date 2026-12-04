# Plan P1-04 des réactions au blocage

Le parcours opt-in `block-v3` ouvre les choix de Délestage et de Farceur avant le calcul des dés. La résolution poursuit dans le même journal le blocage déclaré et son éventuel second blocage de Frénésie. Les anciens journaux restent lisibles avec leur version d’origine.

1. Vérifier B08 avec un Délestage accepté ou refusé. Journaliser les dés nommés du moteur de passe existant. Employer les receveurs autorisés par ce moteur et exposer leur choix au défenseur. Tester une passe ratée, une interception et un touchdown.
2. Vérifier B09 avec les deux réactions, le placement de Farceur puis le nouveau calcul des soutiens. Quand les deux réactions sont disponibles, le défenseur choisit laquelle traiter en premier. Recalculer les options de l’autre après application. Tester le changement de possession, la Répulsion et le second bloc de Frénésie après rechargement du journal.
3. Appliquer le placement dans une case libre adjacente à l’attaquant. Le ramassage facultatif de Saison 3 précède les dés du blocage. En Saison 2, le ballon rebondit si le placement l’atteint. Un porteur placé dans l’en-but par Farceur attend la résolution du blocage avant de marquer.
4. Vérifier les contextes `block-v1` et `block-v2`, exécuter les tests du moteur et le contrôle TypeScript, effectuer la revue puis ouvrir la PR.

[Règles de Farceur et de Délestage en Saison 3](https://bloodbowlbase.ru/bb2025/core_rules/skills_and_traits/#trickster-active) · [FAQ Saison 3 sur Délestage et Croquement](https://assets.warhammer-community.com/eng_20-05_blood_bowl_faq_errata-gytvlserev-ngihd3chox.pdf#page=3) · [FAQ Saison 2 sur Farceur](https://assets.warhammer-community.com/eng_29-05_blood_bowl_faq_errata-s5alrome7m-3ic3dmiws6.pdf#page=12)
