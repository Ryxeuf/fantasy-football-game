## ADDED Requirements

### Requirement: Pilote isolé des thèmes de dés
A simulated order SHALL only grant a sandbox entitlement after confirmation and SHALL be refundable without affecting existing grants.

#### Scenario: Duplicate or delayed confirmation
- **WHEN** a confirmation is repeated after refund
- **THEN** no entitlement is recreated

#### Scenario: Revoke a simulated purchase
- **WHEN** the equipped test item is refunded
- **THEN** the free fallback is restored unless a separate grant exists
