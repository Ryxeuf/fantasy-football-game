## ADDED Requirements

### Requirement: Isolation des effectifs hors compétition
Training and friendly matches SHALL finish without writing player progression, injuries, winnings, fans or standings to the original roster.

#### Scenario: Human finishes a practice match
- **WHEN** a human plays the final move in training
- **THEN** the result is committed and broadcast without running roster settlement

#### Scenario: Friendly game
- **WHEN** a match without a league season ends
- **THEN** both online modes preserve the participating teams
