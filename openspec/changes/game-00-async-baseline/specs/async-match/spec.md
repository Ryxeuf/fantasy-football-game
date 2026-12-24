## ADDED Requirements

### Requirement: Caractériser les transitions concurrentes

La suite DOIT isoler la persistance et observer le nombre et l'ordre des écritures du service réel.

#### Scenario: Deux commandes concurrentes
- WHEN deux appels lisent le même état avant écriture
- THEN le test DOIT relever leurs numéros de tour et leurs réponses

#### Scenario: Interruption après insertion
- WHEN la mise à jour du match échoue après création du tour
- THEN le test DOIT vérifier ce qui reste enregistré et ce qui a été diffusé

#### Scenario: Décision adverse
- WHEN le coach B répond à une décision pendant le tour de A
- THEN le test DOIT identifier si la commande parvient au moteur
