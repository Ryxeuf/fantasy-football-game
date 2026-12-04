# Plan P0 de résolution interruptible

Le moteur TypeScript conserve ses transitions et ses règles. La P0 établit leur comportement de référence et teste le rejeu strict sur un module interne. La décision d'architecture et les mesures sont consignées dans [l'ADR](../../engine-resolution-p0.md).

1. Exclure l'archive `data/` du contexte Docker. Vérifier la règle pour les deux Dockerfiles à contexte racine.
2. Caractériser `applyMove` pour une esquive à 3+, jet de 2, refus ou relance à 5. Consigner le nombre de dés et le coach décisionnaire sur les seuils de force dans les deux sens. Réutiliser les suites existantes pour les interactions complexes.
3. Définir les contrats dans `packages/game-engine/src/resolution/contracts.ts`. Le journal ordonné relie chaque jet, décision et événement à un identifiant logique. `dice-recorder.ts` contrôle les faces, le résultat et l'identité. `decision-manager.ts` contrôle le coach, l'option et le caractère obligatoire. Vérifier chaque primitive avec Vitest.
4. Implémenter `startResolution` et `resumeResolution` dans `command-runner.ts`. Une commande exécute une procédure synchrone injectée sur un clone de l'état. Une reprise complète le choix en attente, rejoue le préfixe et renvoie les seuls événements nouveaux. Tester deux décisions successives après sauvegarde JSON, coach ou option invalide, révision obsolète, version incompatible, préfixes incomplets et événements altérés. La validation métier de la commande est injectée et s'exécute avant tout jet.
5. Mesurer le coût d'une résolution et de deux reprises avec un contexte de match. Relancer les suites et vérifier la couverture avant d'ouvrir la PR vers `main`. La tranche P1 portera sur l'adaptation d'une esquive au moteur actif.
