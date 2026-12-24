# Choix de conception

Le temps réel reste le choix initial pour les clients existants. En asynchrone, le serveur désactive le chrono court, bloque les forfaits de déconnexion et démarre le délai de 24, 48 ou 72 heures au coup d’envoi. Les déplacements du même coach conservent la date limite. Une décision GAME-02 suspend le délai et sa résolution ouvre un nouveau délai. Le traitement périodique existant gère les expirations. Aucun effet de progression de fin de match ne doit modifier une équipe en amical asynchrone.

Les flags de présentation play_matchmaking et play_advanced_options sont désactivés à la création, y compris pour les administrateurs, hors environnement forcé. Les overrides individuels restent disponibles. ai_training contrôle la branche solo. Le mode Histoire reste à développer. Un lien /play?join=ID préremplit le formulaire sans rejoindre automatiquement.

Pour la recette, créer un duel 48 h, sélectionner une équipe et copier le lien. Ouvrir le lien avec un autre compte, rejoindre et choisir une équipe. Accepter des deux côtés, préparer le terrain et lancer le match. Vérifier la reprise après trois minutes hors ligne, la stabilité du délai pendant le tour, la réaction adverse après reconnexion et les effectifs après clôture.
