## ADDED Requirements

### Requirement: Career statistics
The public coach profile SHALL show played matches, wins, draws, losses, touchdowns, casualties and league/cup/online breakdown without awarding achievements.

#### Scenario: Mixed results
- **WHEN** a coach has eligible online, league and cup matches
- **THEN** each is counted once and total equals wins plus draws plus losses

### Requirement: Public discovery
The directory SHALL list only public active coaches and stable links SHALL resolve the correct account.

#### Scenario: Privacy
- **WHEN** a coach hides their profile
- **THEN** their data is no longer returned by public profile and directory endpoints.
