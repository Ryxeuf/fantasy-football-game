## ADDED Requirements

### Requirement: Catalogue administrable
Un administrateur SHALL pouvoir créer et éditer un badge. Le slug SHALL être unique et stable. Un badge archivé SHALL rester en base et ne SHALL pas être attribuable.

#### Scenario: Création de la distinction fondateur
- **WHEN** un administrateur crée un badge valide de slug unique
- **THEN** le catalogue expose sa définition et permet son attribution manuelle

### Requirement: Attribution auditée
Un administrateur SHALL pouvoir attribuer ou retirer un badge à un coach. Une paire coach/badge SHALL être unique. Les mutations SHALL être journalisées.

#### Scenario: Double attribution
- **WHEN** une attribution déjà existante est demandée
- **THEN** la requête est refusée sans créer une seconde ligne

### Requirement: Profil public
Le profil public SHALL afficher uniquement les badges publics, non archivés et non expirés des coachs visibles. L'API publique SHALL exclure les données internes d'attribution.

#### Scenario: Badge retiré
- **WHEN** un badge est retiré par un administrateur
- **THEN** le prochain chargement des badges publics ne le contient plus
