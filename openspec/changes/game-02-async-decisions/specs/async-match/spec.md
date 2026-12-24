## ADDED Requirements

### Requirement: Décision suspendue
Le serveur SHALL réserver la reprise au coach désigné.

#### Scenario: Réaction adverse
- **WHEN** une réaction est demandée au défenseur
- **THEN** le coach actif ne peut plus jouer et le défenseur retrouve son choix après reconnexion

#### Scenario: Reprise
- **WHEN** la réponse correspond à la décision et à la révision
- **THEN** le moteur réutilise le journal enregistré sans retirer les dés déjà connus
