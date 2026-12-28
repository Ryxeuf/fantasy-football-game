# Conception

Ne pas déclencher les écritures post-match sur l’effectif original dans une partie en ligne sans saison ou contre IA. Conserver la transaction du résultat, le journal et les notifications. Le modèle Match possède leagueSeasonId, leagueRoundId et leaguePairingId. Les coupes utilisent CupPairing.localMatch et une feuille dédiée. Aucune conversion automatique entre ces deux modèles.
