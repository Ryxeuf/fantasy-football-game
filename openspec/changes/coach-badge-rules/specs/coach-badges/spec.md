## ADDED Requirements

### Requirement: Règle déclarative
Un administrateur SHALL pouvoir enregistrer une règle ET/OU, la désactiver et la supprimer. Une règle invalide SHALL être refusée.

#### Scenario: Aperçu rétroactif
- **WHEN** un administrateur prévisualise une règle valide
- **THEN** les coachs éligibles sans attribution antérieure sont listés par page sans écriture

### Requirement: Attribution idempotente
Une règle active SHALL être évaluée périodiquement. L'attribution SHALL être unique et auditée.

#### Scenario: Retrait manuel
- **WHEN** un administrateur retire un badge
- **THEN** le badge disparaît du profil et les traitements automatiques ultérieurs ne le réattribuent pas
