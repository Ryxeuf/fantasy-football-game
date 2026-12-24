# Architecture

Le placement tactile présente les positions du moteur avec la ligne centrale en haut pour les deux camps. Le moteur valide chaque destination, puis le bouton Prêt conserve le parcours de sauvegarde existant.

GET /match/:id/sequence vérifie la participation et projette les tours enregistrés dans leur ordre. Le lecteur ne tire aucun dé. Les journaux de résolution partagés entre plusieurs tours sont dédupliqués par identifiant de dé. Les autres jets instrumentés sont enregistrés avec leur coup. Les thèmes des deux coachs sont figés au démarrage des nouveaux duels. Un jet neutre ou sans thème utilise le dé standard. Le curseur de lecture local dépend du match et du camp. Un autre navigateur reprend depuis le début.

## Limites

Les anciens totaux seuls restent des totaux. Les chemins qui tirent directement une valeur aléatoire sans journal ni instrumentation ne fournissent pas toujours un dé individuel ni son acteur. Les messages de journal non structurés sont présentés en texte. La lecture reconstruit actuellement la séquence complète. Évaluer une pagination avant les longs historiques.
