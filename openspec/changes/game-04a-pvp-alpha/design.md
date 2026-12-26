Réutiliser les factories et les endpoints publics E2E, sans injection d'état de match ni moteur simulé. Le scénario de référence envoie les commandes successivement avec deux identités indépendantes et contrôles de révision. Un scénario de fin de tour sans action complexe qualifie le cycle des deux mi-temps, pas l'intégralité des règles. Les réactions adverses, le navigateur Pixi et la reprise inter-processus PostgreSQL restent des portes séparées à vérifier explicitement.

## Corrections
Le placement sélectionnait le dernier tour de type placement au lieu du dernier état, y compris à la mi-temps ; il écrivait aussi avant de vérifier le coach. La transaction sélectionne désormais le snapshot sous verrou et reconstruit uniquement la formation courante avec le moteur, puis journalise une transition valide. Une lecture terminale choisit également le dernier snapshot et non le coin toss. L'amical async ne consomme plus les suspensions du roster d'origine au démarrage.

## Validation locale
Tests de route avec moteur réel pour la formation, tests unitaires de démarrage et de lecture terminale. Le scénario API complet et le navigateur restent en attente : l'exécuteur local refuse l'IPC tsx et le schema engine SQLite échoue. Aucun PostgreSQL local n'est disponible.
