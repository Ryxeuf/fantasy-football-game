# GAME-01 — Fiabiliser les coups asynchrones

## Why

Une perte de réponse Socket.IO déclenche une requête HTTP. Deux processus peuvent alors traiter le même coup. Une panne entre les écritures du tour et du match désynchronise le plateau et le coach attendu.

## What Changes

Un identifiant accompagne chaque intention du plateau et une révision indique le dernier état observé. Le serveur arbitre les écritures concurrentes en base et conserve le résultat accepté. Les règles et les choix adverses restent hors périmètre.

## Impact

Les clients historiques restent compatibles. Seules les commandes portant les deux métadonnées bénéficient de la déduplication et de la vérification de révision.
