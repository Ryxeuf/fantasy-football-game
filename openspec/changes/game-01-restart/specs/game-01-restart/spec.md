## ADDED Requirements

### Requirement: Reprise HTTP entre deux processus
A replayed request SHALL return the same response across process restarts without a second transition.

#### Scenario: Lost response
- **WHEN** a coach retries the command after the first server exits
- **THEN** the new process returns the original receipt and the database contains one command
