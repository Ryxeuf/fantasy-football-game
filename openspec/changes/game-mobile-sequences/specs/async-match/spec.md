## ADDED Requirements

### Requirement: Placement tactile
Le plateau SHALL proposer les réservistes du coach attendu.

#### Scenario: Placement
- **WHEN** le coach touche un joueur
- **THEN** les destinations autorisées sont proposées sans glisser-déposer

### Requirement: Présentation des dés
Le lecteur SHALL présenter les résultats enregistrés sans nouveau tirage.

#### Scenario: Reprise
- **WHEN** une décision reprend le même préfixe de journal
- **THEN** chaque dé déjà enregistré conserve sa valeur et son identifiant
