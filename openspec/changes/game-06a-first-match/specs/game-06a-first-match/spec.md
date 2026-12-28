## ADDED Requirements

### Requirement: Exercices du premier match
A coach SHALL be able to practise the introductory steps without using a real roster.

#### Scenario: Retry
- **WHEN** an answer is incorrect
- **THEN** the coach can try again without affecting match state

#### Scenario: Training is unavailable
- **WHEN** online play or training is disabled
- **THEN** the tutorial offers no direct training link
