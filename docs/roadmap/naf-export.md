# NuffleArena · Dossier NAF

## Fiche de référencement proposée

**NuffleArena** · [nufflearena.fr](https://nufflearena.fr) · Application web en français et anglais pour gérer des équipes, des compétitions, les rondes et les feuilles de match.

> NuffleArena helps tournament organisers manage rosters, pairings and match sheets. Organisers can review completed games, check coach identities against the NAF directory and download a UTF-8 XML results file. The export is in beta. The organiser controls validation and submission.

Aucune demande envoyée. Avant de proposer cette fiche, joindre une capture anonymisée du rapport, la version testée, un contact de maintenance et la preuve de contrôle externe. Ne pas revendiquer de certification.

## Contrôle reproductible

Dans `apps/web`, lancer `pnpm exec vitest run naf-results coach-files.test CupRoundsView`. Dans `apps/server`, lancer `pnpm exec vitest run cup-rounds.test`.

La coupe synthétique de `apps/web/app/cups/[id]/naf-results.test.tsx` reste locale. Les rondes arrivent en ordre inverse. Après lecture du XML, on attend deux coachs, deux parties et les résultats suivants.

| Ronde | Heure locale | Domicile | Extérieur | Particularité |
|---|---|---|---|---|
| 1 | 09 h 00 | Éric 1 | Ada 3 | Équipe A du match à l’extérieur |
| 2 | 11 h 00 | Éric 3 | Ada 1 | Équipe A à domicile |

Une exemption, une annulation et un forfait validé figurent dans les exclusions. Vérifier ces décisions avec l’organisateur. Un abandon après le début du match mérite un examen manuel. Le fichier ne prend en charge qu’une race par coach. Les données de valeur d’équipe et de blessures absentes de la vue ne sont pas inventées.

## Validation externe à effectuer

1. Sur une coupe réelle autorisée, ouvrir les résultats terminés ou archivés comme créateur ou administrateur. Pointer chaque ligne contre les feuilles et contrôler les exclusions avant de continuer.
2. Saisir les heures locales dans l’ordre et la race en anglais. Comparer les noms et numéros avec les fiches de l’annuaire. Les contrôles locaux couvrent le format et les doublons. Ils ne confirment pas l’adhésion.
3. Télécharger le XML et contrôler le fichier avec le [validateur NAF](https://www.thenaf.net/xmlcheck.php) avec l’accord de l’organisateur. Ne jamais déposer la coupe synthétique. Le téléchargement local et le lien ne transmettent pas le fichier.
4. Consigner la date, la version du site, les comptes de matchs et d’exclusions, les éventuels messages anonymisés et le résultat. Garder la bêta jusqu’à concordance avec les feuilles et validation externe. La soumission officielle est une opération distincte à la charge de l’organisateur.

Références — [Soumission des résultats](https://www.thenaf.net/tournaments/running-a-tournament/submit-results/), [exemple XML et validation](https://www.thenaf.net/2023/08/tournament-director-blog-august-2023/), [erreurs fréquentes](https://www.thenaf.net/tournaments/running-a-tournament/score/xml-fails/).
