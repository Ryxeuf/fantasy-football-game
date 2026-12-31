# Figurines personnalisables du plateau

Les 32 équipes du compendium Saison 3 utilisent une planche neutre et deux masques WebP indépendants (maillot et détails d'armure). Les illustrations sont des créations originales du projet. Les accessoires, peaux, fourrures et socles ne sont pas teintés.

## Format et extension

- Un atlas horizontal par couche, une cellule de 160 × 160 pixels par poste, même ordre dans les trois couches.
- Les rôles, libellés, alias de postes et rectangles sont définis dans `packages/game-engine/src/rosters/team-sprites.ts`. Les alias couvrent les slugs et noms portés par les deux référentiels de positions. Ce registre est uniquement visuel et ne modifie pas les règles ni les rosters en base.
- Lors d’une refonte d’atlas, incrémenter la révision de ses trois URL dans le registre pour éviter de mélanger les anciennes images en cache avec les nouvelles cellules.
- Les noms et numéros sont rendus dynamiquement sur le plateau ; ils ne sont pas incorporés aux fichiers d'illustration.
- Les figurines à terre ou sonnées réutilisent la pose existante par rotation. Un poste non représenté ou un chargement d'atlas échoué conserve les pions de secours.
- La palette est enregistrée sur l'équipe et figée dans le snapshot d'un nouveau match. Aucune opération d'achat ni règle de jeu ne change.

## Packs

- Humains : trois-quart, lanceur, receveur, blitzer, ogre, aspirant Halfling (6 cellules, 960 × 160).
- Skavens : rat des clans, lanceur, blitzer, coureur d'égouts encapuchonné avec cape personnalisable, rat ogre (5 cellules, 800 × 160).
- Gobelins : trois-quart, bomba, cinglé, fanatique, échassier à ressort, ouligan, plongeur de la mort, troll entraîné.
- Orques : trois-quart orque, trois-quart gobelin, lanceur orque, blitzer orque, bloqueur Kosto, troll (6 cellules, 960 × 160).
- Nains : trois-quart nain, coureur nain, tueur de trolls, blitzer nain, roule-mort (5 cellules, 800 × 160).
- Hommes Lézard : trois-quart Skink, bloqueur Saurus, Skink Caméléon, Kroxigor (4 cellules, 640 × 160).
- Morts ambulants : trois-quart squelette, trois-quart zombie, coureur goule, blitzer revenant, momie (5 cellules, 800 × 160).

- Elfes sylvains : trois-quart, lanceur, receveur, danseur de guerre, homme-arbre de la Loren (5 cellules, 800 × 160).
- Elfes noirs : trois-quart, coureur, assassin, blitzer, furie (5 cellules, 800 × 160).
- Élus du Chaos : trois-quart homme-bête, bloqueur élu, troll du Chaos, ogre du Chaos, minotaure (5 cellules, 800 × 160).

- Amazones : guerrière aigle, guerrière python, guerrière piranha, guerrière léopard (4 cellules, 640 × 160).
- Horreurs nécromantiques : trois-quart zombie, coureur goule, spectre, golem de chair, loup-garou (5 cellules, 800 × 160).
- Halflings : aspirant, balaise, receveur, homme-arbre de l'Altern (4 cellules, 640 × 160).

- Rois des Tombes : trois-quart squelette, gardien des tombes, lanceur, blitzer (4 cellules, 640 × 160).
- Vampires : trois-quart sbire, coureur vampire, blitzer vampire, lanceur vampire, vargheist (5 cellules, 800 × 160). Le poste Vampire générique de Saison 2 utilise la figurine du blitzer.
- Nurgle : trois-quart putrescent, boursoufflé, pestigor, rejeton putride (4 cellules, 640 × 160).

- Orques noirs : malabar gobelin, orque noir, troll entraîné (3 cellules, 480 × 160).
- Hauts Elfes : trois-quart, guerrier Phoenix, prince Dragon, lion Blanc (4 cellules, 640 × 160).
- Ogres : trois-quart gnoblar, bloqueur ogre, botte-nabots ogre (3 cellules, 480 × 160).

- Nains du Chaos : trois-quart hobgobelin, bloqueur nain du Chaos, surineur sournois, forgeflamme, centaure taureau, minotaure (6 cellules, 960 × 160).
- Noblesse impériale : valet impérial, garde du corps, lanceur impérial, blitzer noble, ogre (5 cellules, 800 × 160).
- Bretonniens : écuyer, lanceur chevalier, receveur chevalier, chevalier du Graal (4 cellules, 640 × 160).

- Alliance du Vieux Monde : Trois-Quart Humain, Aspirant Halfling, Trois-Quart Nain, Lanceur Humain, Receveur Humain, Coureur Nain, Blitzer Humain, Tueur de Trolls Nain, Blitzer Nain, Homme-arbre, Ogre (11 cellules, 1760 × 160).
- Bas-Fonds : Trois-quart Gobelin, Trois-quart Snotling, Skaven du Clan du Rat, Lanceur Skaven, Coureur d'égout, Blitzer Skaven, Troll, Rat-ogre (8 cellules, 1280 × 160).
- Gnomes : Trois-quart Gnome, Gnome Illusioniste, Renard Sylvestre, Belluaire Gnome, Homme-Arbre, Gnome avec pilonneuse (S2), Lanceur de Dynamite (S2) (7 cellules, 1120 × 160).
- Khorne : Marauder Sanglant, Rabatteur Sanglant, Khorngor, Rejeton Sanglant, Bloodletter (S2) (5 cellules, 800 × 160).
- Nordiques : Pillard Nordique, Sanglier de Secours, Berzerker Nordique, Valkyrie, Ulfwerener, Yéti, Coureur à bâton (S2), Lanceur (S2) (8 cellules, 1280 × 160).
- Renégats du Chaos : Trois-Quart Humain Renégat, Gobelin Renégat, Orque Renégat, Skaven Renégat, Elf noir Renégat, Lanceur Humain Renégat, Troll Renégat, Ogre Renégat, Minotaure Renégat, Rat Ogre Renégat (10 cellules, 1600 × 160).
- Slann : Trois-quart Slann, Receveur Slann, Blitzer Slann, Kroxigor (4 cellules, 640 × 160).
- Snotlings : Trois-quart Snotling, Échassier, R'bondisseur, Lance-champis, Chariot à Pompe, Troll entrainé (6 cellules, 960 × 160).
- Union elfique : Trois-quart Elfe, Lanceur Elfe, Receveur Elfe, Blitzer Elfe (4 cellules, 640 × 160).
- Gobelins de la Nuit : Trois-quart Gobelin de la Nuit, Gardien de Squigs, Chevaucheur de Squig, Dompteur de Squig, Squig des Cavernes, Troll entrainé (6 cellules, 960 × 160).

Les figurines de l’Alliance du Vieux Monde réutilisent les illustrations humaines, naines et halflings existantes, dans un atlas indépendant. Les cinq postes historiques propres à la Saison 2 ont des cellules supplémentaires identifiées (S2).

La personnalisation de tous ces maillots reste réservée au flag `online_play`, côté interface et API.

Pour un nouveau pack, ajouter les trois fichiers, les alias du référentiel et l'entrée du registre, puis tester le chargement, l'éditeur de maillot, la position inconnue et les états couchés. Tester les palettes opposées et les matchs miroir sur téléphone et desktop.
