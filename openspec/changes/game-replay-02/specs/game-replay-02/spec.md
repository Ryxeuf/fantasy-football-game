## ADDED Requirements

### Requirement: Navigation par temps forts
A replay SHALL let a coach jump to the beginning of a turn, a score change or a turnover and pause playback.

#### Scenario: Jump during playback
- **WHEN** a coach selects a highlight
- **THEN** playback stops at the stored frame with no roll or mutation

#### Scenario: Older matches
- **WHEN** a stored frame has no log
- **THEN** the replay still displays its board
