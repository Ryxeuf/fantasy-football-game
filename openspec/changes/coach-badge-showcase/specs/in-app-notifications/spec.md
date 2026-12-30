## ADDED Requirements

### Requirement: Notification de distinction
Une nouvelle attribution de badge non interne SHALL déclencher une notification visible uniquement par son destinataire, après commit.

#### Scenario: Doublon
- **WHEN** une règle réévalue un badge déjà acquis
- **THEN** aucune notification supplémentaire n’est créée
