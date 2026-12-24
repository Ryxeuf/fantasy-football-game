## ADDED Requirements

### Requirement: Commande de jeu atomique
Le serveur SHALL sérialiser les coups par match et conserver le reçu avec le snapshot.

#### Scenario: Accusé perdu
- **WHEN** le même coach retransmet la même commande par HTTP après Socket.IO
- **THEN** le serveur restitue le reçu sans nouveau tirage, tour ou diffusion

#### Scenario: Conflit de révision
- **WHEN** deux intentions différentes ciblent la même révision
- **THEN** une seule est appliquée et la seconde reçoit un conflit

#### Scenario: Panne avant validation
- **WHEN** la mise à jour du match échoue
- **THEN** le tour et le reçu sont annulés et aucune diffusion ne part

#### Scenario: Reconnexion
- **WHEN** un client se reconnecte après un événement technique
- **THEN** il retrouve la dernière révision enregistrée avec un plateau
