# Conception

Ne pas déclencher les écritures post-match sur l’effectif original dans une partie en ligne sans saison ou contre IA. Conserver la transaction du résultat, le journal et les notifications. Le modèle Match possède leagueSeasonId, leagueRoundId et leaguePairingId. Les coupes utilisent CupPairing.localMatch et une feuille dédiée. Aucune conversion automatique entre ces deux modèles.

Le matchmaking identifié par MatchQueue conserve son Elo. Un pairing lié à une feuille attend la validation du commissaire, sans seconde attribution à la fin du jeu. La liaison automatique des événements à la feuille reste à réaliser.
