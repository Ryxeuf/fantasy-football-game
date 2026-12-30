# NuffleArena · audit P0 du 30 décembre 2026

Référence main 9c9fd18 (1.278.0). Inspection du code web et des tests, sans accès aux valeurs des flags en production.

| Lot | Existant | Décision et vérification |
|---|---|---|
| AUDIT-01 | Match sur table dans local-matches, partage dans r, Sevens dans le builder, profils publics dans coach. | Retirer ces créations de la liste des manques. Comparer les parcours sur téléphone avant une refonte. Conserver les flags du jeu en ligne, maillots et PDF. |
| GROWTH-01 | Catalogue public /teams avec données structurées. | Métadonnées et accès direct au builder avec saison. Demande externe de référencement à soumettre séparément après vérification des liens publics. |
| ROSTER-01 | Duplication depuis une équipe et liens préremplis. | Modèle JSON v1 pour le mode simple, par roster, saison et format. Uniquement postes et staff. Aucun lien de compétition ou identifiant de coach. Import dans un brouillon avec confirmation. La création serveur conserve la validation finale. |
| MOBILE-01 | Manifeste installé dans layout, sw.js pour le push. Les deux tailles annoncées pointaient sur le même PNG 1024. | Icônes aux dimensions déclarées, rotation libre et raccourci de création. Tester installation Android/iOS, rotation et partage natif. Aucun cache de données privées. Hors connexion en P1. |
| COMP-01 | Identité NAF vérifiable dans le profil. Le DTO des rondes donne un pseudo local et un slug, sans numéro NAF garanti. | Export XML bêta réservé dans l’interface aux organisateurs et admins après clôture. Saisie locale des identités et horaires. Aucun envoi. Tester sur une coupe témoin avec le validateur NAF avant de déclarer la compatibilité. Hors périmètre des essais, non-membres et coachs multiraces. |
| I18N-01 | 1 361 chemins de valeurs identiques dans les dictionnaires web FR et EN. Des libellés restent codés en français, notamment dans les coupes et le profil. | Traduire les badges et les nouveaux outils. La parité des clés ne prouve pas la couverture de toutes les pages. |
| SOCIAL-01 | Profil, stats, règles de badges, attribution manuelle, confidentialité du soutien et trois favoris déjà livrés. | Préserver le filtrage serveur. Vérifier affichage et ordre en français et anglais. |

## Recette de l’export

Comparer les scores A/B inversés et le nombre de parties hors exemptions. Refuser les feuilles en attente et les identités dupliquées. Vérifier les noms de races anglais et dates avant test. Les éléments coach et playerRecord suivent les exemples du [directeur des tournois](https://www.thenaf.net/2023/08/tournament-director-blog-august-2023/). L’enveloppe et les champs optionnels restent à confirmer par un test externe selon la [procédure NAF](https://www.thenaf.net/tournaments/running-a-tournament/score/uploading-results/). Ne pas finaliser de résultats de test.
