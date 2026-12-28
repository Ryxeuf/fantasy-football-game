## ADDED Requirements
### Requirement: Trajet confirmé
Le serveur SHALL contrôler chaque case et préserver l’ordre des pas.
#### Scenario: Approche de Blitz
- **WHEN** la cible est adjacente au dernier point choisi
- **THEN** le chemin reste identique et le blocage reste à confirmer
#### Scenario: Interruption
- **WHEN** une décision interrompt le trajet
- **THEN** aucune case suivante n’est jouée
### Requirement: Frénésie
Le moteur SHALL distinguer les deux blocages.
#### Scenario: Dernier point dépensé
- **WHEN** le premier blocage de Blitz utilise le dernier PM et repousse la cible debout
- **THEN** le sprint disponible précède les dés du second blocage
