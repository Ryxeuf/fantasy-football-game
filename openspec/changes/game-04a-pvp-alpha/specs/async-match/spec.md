## ADDED Requirements

### Requirement: Reprise canonique pendant tout le match
Un coach SHALL retrouver le dernier état validé du match à chaque lecture, y compris au replacement de mi-temps et après sa fin.

#### Scenario: Deux mi-temps en amical
- **WHEN** deux coachs initient un match asynchrone et alternent leurs commandes et placements jusqu'à la fin
- **THEN** les deux identités retrouvent le même état terminal, sans modification de leurs effectifs d'origine.
