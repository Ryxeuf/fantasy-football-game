## ADDED Requirements

### Requirement: Conserver les titulaires
The coach SHALL be able to replace a starter with an active reserve without losing the selection when changing formation.

#### Scenario: Replacement before kickoff
- **WHEN** the current coach selects an active substitute and a starter
- **THEN** the substitute takes that square and the starter returns to the bench without submitting the lineup

#### Scenario: Invalid substitution
- **WHEN** the selected player is unavailable or belongs to the other coach
- **THEN** the lineup remains unchanged
