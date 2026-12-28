## ADDED Requirements

### Requirement: Ambiance sur les deux terrains
Both pitches SHALL respect the match sound pack and suppress playback in hidden tabs.

#### Scenario: Background resync
- **WHEN** a background match receives several events
- **THEN** returning to the tab does not replay those events

#### Scenario: Simultaneous events
- **WHEN** a movement and turnover arrive together
- **THEN** the most important cue plays once
