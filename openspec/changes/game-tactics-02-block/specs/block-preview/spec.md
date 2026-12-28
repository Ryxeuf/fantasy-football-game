## ADDED Requirements

### Requirement: Preview a selected block
The coach controls SHALL show base strength, assists and dice for a selected legal contact block when movement_planner is enabled.

#### Scenario: Defender chooses
- **WHEN** the defending strength with assists exceeds attacking strength
- **THEN** the preview identifies the opposing coach as chooser before confirmation

#### Scenario: No preview
- **WHEN** the flag is off or no legal contact block is selected
- **THEN** the controls show no block estimate
