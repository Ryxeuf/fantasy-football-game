## ADDED Requirements

### Requirement: Public badge gallery
The system SHALL list only discoverable, public, unarchived badges and count active awards visible under profile and Ko-fi privacy settings.

#### Scenario: Hidden badge
- **WHEN** a badge is archived, internal or not discoverable
- **THEN** it SHALL NOT appear in the public gallery.

#### Scenario: Public holder count
- **WHEN** an award is revoked, expired or hidden by profile or supporter privacy
- **THEN** it SHALL NOT contribute to the public holder count.

### Requirement: Competition rules
The system SHALL allow an administrator to target a specific public cup or league season for participation or championship awards after closure.

#### Scenario: Completed event
- **WHEN** a configured public competition is completed and a coach is an eligible participant or validated champion
- **THEN** the existing automatic rule mechanism SHALL grant the badge once.

#### Scenario: Unfinished playoff
- **WHEN** a cup has playoffs without a completed non-drawn final
- **THEN** no cup champion award SHALL be granted.
