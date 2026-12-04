# Saisie partagée de la feuille de coupe

## ADDED Requirements

### Requirement: Concurrence et double validation en coupe

La feuille de coupe DOIT utiliser les mêmes règles de concurrence que la feuille de ligue, avec le profil de saisie de la coupe et sans effets sur les rosters. Lorsque la double validation est active, les soumissions nécessaires DOIVENT correspondre au contenu courant. Le coach forfaitaire demeure exempté de soumission.

#### Scenario: Deux actions similaires en saisie simplifiée

- WHEN un coach saisit un touchdown qui ressemble à une action déjà enregistrée
- THEN la feuille DOIT montrer le doublon possible
- AND le coach DOIT pouvoir confirmer qu’il s’agit d’un autre touchdown

#### Scenario: Correction après soumission en coupe

- WHEN un coach ou le commissaire modifie un élément commun après les deux soumissions
- THEN les deux soumissions DOIVENT être renouvelées avant la validation sous double validation
