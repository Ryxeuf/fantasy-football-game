## ADDED Requirements

### Requirement: Read-only dice replay
Replay SHALL leave the live cursor and match untouched.

#### Scenario: Exit replay early
- **WHEN** a coach reviews past rolls and closes the viewer
- **THEN** the last acknowledged live step remains unchanged

#### Scenario: New roll
- **WHEN** a new live step arrives
- **THEN** the viewer yields to the live sequence
