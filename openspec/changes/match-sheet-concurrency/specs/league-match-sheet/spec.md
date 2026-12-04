# Saisie partagée de la feuille de ligue

## ADDED Requirements

### Requirement: Écritures concurrentes compatibles

Deux coachs DOIVENT pouvoir ouvrir la même feuille et enregistrer des modifications indépendantes. Le coach ne modifie que les données de son équipe et les champs communs. Le commissaire peut corriger les deux côtés.

#### Scenario: Les deux coachs enregistrent les gains de leur équipe

- WHEN chaque coach modifie les gains de son équipe depuis la même version
- THEN les deux modifications DOIVENT être conservées

#### Scenario: Les deux coachs changent la météo

- WHEN la météo enregistrée a changé depuis le début de la saisie
- THEN l’API DOIT signaler le conflit
- AND l’interface DOIT garder la saisie locale et proposer de résoudre le conflit

### Requirement: Journal et résultats

Une tentative d’ajout répétée DOIT retrouver l’action déjà enregistrée. Si deux tentatives distinctes désignent une action similaire, la seconde DOIT demander confirmation.

#### Scenario: Deux soumissions simultanées

- WHEN les deux coachs soumettent le contenu qu’ils ont consulté
- THEN les deux horodatages DOIVENT être conservés et le statut DOIT devenir `both_submitted`

#### Scenario: Échec de la validation

- WHEN un échec survient pendant l’application des effets du match
- THEN la feuille, le résultat et les effets enregistrés DOIVENT revenir à l’état antérieur
