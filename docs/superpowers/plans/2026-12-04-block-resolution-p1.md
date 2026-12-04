# Plan P1-02 de résolution du blocage simple

La tranche reprend le blocage classique à un, deux ou trois dés. Elle réutilise le calcul de force et de soutiens ainsi que la résolution des résultats du moteur. Le même runner que pour l’esquive conserve les jets et présente, lorsqu’il y a plusieurs dés, une option par dé physique.

1. Écrire les tests de caractérisation et de reprise. Couvrir les forces égales, l’avantage des deux côtés, les soutiens, le cas du double exact, les faces identiques, les interactions Blocage, Esquive et Tacle, les choix invalides et le coach défenseur après rechargement JSON.
2. Extraire la création du RNG de rejeu depuis l’esquive en préservant ses clés et son format. Identifier les jets de blocage, Répulsion, Intrépide, armure et blessure par la foule à leurs points d’appel.
3. Ajouter `startBlockResolution`, `resumeBlockResolution` et l’adaptateur de `BLOCK_CHOOSE`. Le coach répond avec un identifiant de dé et une révision. L’adaptateur legacy traduit une face vers sa première occurrence et vérifie les identifiants des joueurs. Une poussée, une poursuite ou un apothicaire qui suit apparaît dans l’état du moteur pour le lot qui prend en charge ce choix.
4. Comparer les états complets et la consommation de dés à la transition historique. Exécuter les suites et la revue avant publication.

Le calcul du double exact conserve la caractérisation de la P0. Les changements de conformité par édition feront l’objet de scénarios distincts. Blitz, Frénésie, Blocage multiple, Délestage et débuts d’activation à jet relèvent des autres tranches. La persistance transactionnelle et l’activation dans les matchs en ligne sont traitées dans les lots de raccordement.

## Contrat du pilote

- `startBlockResolution` reçoit le même état, format, identifiant de commande et numéro de révision que l’esquive. L’équipe qui déclare le blocage est vérifiée avant tout tirage. Un blocage hors de la tranche renvoie `unsupported` à l’appelant qui sélectionne le moteur.
- `resumeBlockResolution` accepte une révision, un identifiant de décision et l’identifiant d’une option. Chaque option porte l’identifiant du dé dans le journal. Le coach décisionnaire est l’équipe du joueur que désigne le calcul des forces. Il peut s’agir du défenseur pendant le tour de l’attaquant.
- `resumeLegacyBlockChoice` adapte la commande existante `BLOCK_CHOOSE`. L’adaptateur vérifie les deux joueurs et la face choisie. Si plusieurs dés affichent la même face, la première occurrence est utilisée. Le choix par identifiant de dé conserve chaque occurrence.
- Le résultat de reprise conserve les jets de blocage et ne publie que les nouveaux événements. Les éventuels choix suivants restent dans les champs historiques de `GameState` jusqu’à leur migration. Le contexte de rejeu reste dans le stockage de confiance de l’appelant.
