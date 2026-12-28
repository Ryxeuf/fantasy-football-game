## ADDED Requirements

### Requirement: Passage de main pendant le placement asynchrone
Le serveur SHALL préserver le placement, le coup d’envoi et les décisions en attente face à une fin de tour forcée.

#### Scenario: Mi-temps
- **WHEN** le premier coach valide sa formation
- **THEN** le second coach prend la main sans échéance de jeu et une commande de jeu ne peut pas sauter le placement.
