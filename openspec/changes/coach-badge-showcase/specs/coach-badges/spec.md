## ADDED Requirements

### Requirement: Distinctions favorites
Un coach SHALL pouvoir consulter ses badges et sélectionner jusqu’à trois distinctions publiques acquises, dans l’ordre voulu. La lecture publique SHALL ignorer tout badge devenu invisible.

#### Scenario: Consentement retiré
- **WHEN** un coach retire son consentement Ko-fi
- **THEN** le badge disparaît du profil, y compris des favoris, sans effacer l’attribution

#### Scenario: Badge appartenant à un autre coach
- **WHEN** un coach tente d’épingler un badge qu’il n’a pas acquis
- **THEN** la demande est refusée
