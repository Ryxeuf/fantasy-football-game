## ADDED Requirements

### Requirement: Amical asynchrone
Le serveur SHALL préserver un amical asynchrone à la déconnexion.

#### Scenario: Départ du coach
- **WHEN** un coach quitte le match pendant son tour
- **THEN** le forfait de déconnexion ne se déclenche pas

#### Scenario: Invitation
- **WHEN** le destinataire ouvre son lien
- **THEN** le formulaire de participation contient son identifiant de match
