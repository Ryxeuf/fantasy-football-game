## ADDED Requirements

### Requirement: Garde-fous du solo
The practice endpoint SHALL require ai_training. The gameplay loop SHALL not synthesize a turn when the engine offers no move.

#### Scenario: No move
- **WHEN** selection returns null
- **THEN** no turn is written and no dice are rolled

#### Scenario: Setup or suspended decision
- **WHEN** placement or an asynchronous choice is pending
- **THEN** the gameplay loop yields before selecting a move
