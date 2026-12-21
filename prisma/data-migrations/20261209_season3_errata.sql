-- Official Blood Bowl Third Season FAQ/errata published 2026-12-09.
-- Production uses prisma db push, NOT migrate deploy: run this file afterwards.
-- DataMigration makes the correction atomic, once-only and safe on redeploy.
BEGIN;
DO $errata$
BEGIN
  INSERT INTO "DataMigration" ("id") VALUES ('20261209_season3_errata') ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;

  -- Prerequisites are OR-separated by commas in the application's catalogue.
  UPDATE "Skill" SET "requiredSkills" = 'throw-team-mate,kick-team-mate', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ruleset" = 'season_3' AND "slug" IN ('bullseye', 'strong-arm')
      AND ("requiredSkills" IS NULL OR "requiredSkills" = 'throw-team-mate');
  UPDATE "Skill" SET "description" = 'Lors d''un Lancer de Coéquipier, le coach peut relancer une dispersion. Sur un Lancer Superbe, le coéquipier subit deux dispersions au lieu de trois. Requiert Lancer ou Botte de Coéquipier.',
    "descriptionEn" = 'For a Throw Team-mate action, the coach may re-roll one scatter. A superb throw scatters twice rather than three times. Requires either of the two team-mate traits.', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ruleset" = 'season_3' AND "slug" = 'bullseye';
  UPDATE "Skill" SET "description" = 'Ajoute +1 au test de Capacité de Passe lors d''un Lancer de Coéquipier. Requiert Lancer ou Botte de Coéquipier.',
    "descriptionEn" = 'Add one to the Passing Ability test for a Throw Team-mate action. Requires Throw Team-mate or Kick Team-mate.', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ruleset" = 'season_3' AND "slug" = 'strong-arm';
  UPDATE "Skill" SET "description" = 'Pendant son activation, si ce joueur devrait être plaqué ou chuter, lancez un D6. Sur 6, il reste debout et poursuit son activation sans turnover.',
    "descriptionEn" = 'During this player''s own activation, roll a D6 if they would fall over or be knocked down. On a six they stay standing and may continue without a turnover.', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ruleset" = 'season_3' AND "slug" = 'surefoot';

  UPDATE "Inducement" SET "baseCost" = 25000, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ruleset" = 'season_3' AND "slug" = 'prayers_to_nuffle' AND "baseCost" = 10000;

  -- Prices are expressed in kpo on Position (po on Inducement).
  UPDATE "Position" p SET "cost" = 120, "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3'
      AND r."slug" = 'dwarf' AND p."slug" = 'dwarf_roule_mort' AND p."cost" = 170;
  UPDATE "Position" p SET "cost" = CASE WHEN p."cost" = 85 THEN 90 ELSE p."cost" END, "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3'
      AND r."slug" = 'bretonnian' AND p."slug" = 'bretonnian_receveur_chevalier' AND p."cost" = 85;
  UPDATE "Position" p SET "cost" = CASE WHEN p."cost" = 95 THEN 100 ELSE p."cost" END,
    "st" = CASE WHEN p."st" = 3 THEN 4 ELSE p."st" END, "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3'
      AND r."slug" = 'bretonnian' AND p."slug" = 'bretonnian_chevalier_du_graal' AND (p."cost" = 95 OR p."st" = 3);

  -- Modify individual access categories; preserve all other categories and
  -- leave NULL (unconfigured) untouched. Do not copy entire static rosters.
  UPDATE "Position" p SET
    "primarySkills" = array_to_string(array_remove(string_to_array(p."primarySkills", ','), 'G'), ','),
    "secondarySkills" = CASE WHEN p."secondarySkills" IS NULL THEN NULL
      WHEN 'G' = ANY(string_to_array(p."secondarySkills", ',')) THEN p."secondarySkills"
      ELSE concat_ws(',', NULLIF(p."secondarySkills", ''), 'G') END,
    "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3'
      AND r."slug" = 'orc' AND p."slug" = 'orc_bloqueur_kosto';

  -- Earlier errata retained in the December document: repair stale catalogues.
  UPDATE "Position" p SET "secondarySkills" = array_to_string(array_remove(string_to_array(p."secondarySkills", ','), 'M'), ','), "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3'
      AND p."slug" IN ('human_ogre', 'imperial_nobility_ogre', 'old_world_alliance_ogre') AND 'M' = ANY(string_to_array(p."secondarySkills", ','));
  UPDATE "Position" p SET "secondarySkills" = concat_ws(',', NULLIF(p."secondarySkills", ''), 'A'), "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3' AND p."slug" = 'dwarf_coureur_nain'
      AND p."secondarySkills" IS NOT NULL AND NOT ('A' = ANY(string_to_array(p."secondarySkills", ',')));
  UPDATE "Position" p SET "max" = 3, "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3' AND p."slug" = 'old_world_alliance_aspirant_halfling' AND p."max" <> 3;
  UPDATE "Position" p SET "pa" = 4, "updatedAt" = CURRENT_TIMESTAMP
    FROM "Roster" r WHERE p."rosterId" = r."id" AND r."ruleset" = 'season_3' AND p."slug" = 'orc_trois_quart_gobelin' AND p."pa" = 3;

  -- Insert only the missing skill relationships, and remove the replaced
  -- Loner (4+) link on the renegade ogre. Never reset a position's skill list.
  INSERT INTO "PositionSkill" ("id", "positionId", "skillId")
    SELECT 'errata-20261209-' || p."id" || '-' || s."id", p."id", s."id"
    FROM "Position" p JOIN "Roster" r ON r."id" = p."rosterId"
    JOIN "Skill" s ON s."ruleset" = r."ruleset"
    WHERE r."ruleset" = 'season_3' AND (
      (p."slug" = 'bretonnian_receveur_chevalier' AND s."slug" = 'hit-and-run') OR
      (p."slug" = 'old_world_alliance_homme_arbre' AND s."slug" = 'loner-4') OR
      (p."slug" = 'chaos_renegade_ogre_renegat' AND s."slug" IN ('loner-3', 'mighty-blow-1'))
    ) ON CONFLICT ("positionId", "skillId") DO NOTHING;
  DELETE FROM "PositionSkill" ps USING "Position" p, "Roster" r, "Skill" s
    WHERE ps."positionId" = p."id" AND ps."skillId" = s."id" AND p."rosterId" = r."id"
      AND r."ruleset" = 'season_3' AND s."ruleset" = 'season_3' AND p."slug" = 'chaos_renegade_ogre_renegat' AND s."slug" = 'loner-4'
      AND EXISTS (SELECT 1 FROM "PositionSkill" newps JOIN "Skill" news ON news."id" = newps."skillId" WHERE newps."positionId" = p."id" AND news."ruleset" = 'season_3' AND news."slug" = 'loner-3');

  UPDATE "TeamSpecialRule" SET "description" = 'Un joueur de départ hors Gros Bras peut être désigné capitaine et reçoit Pro gratuitement. Si le capitaine quitte le roster, un successeur peut être désigné pendant la préparation de la prochaine rencontre de ligue. Il doit être aligné si possible. Un capitaine ne peut être licencié que suite à une blessure réduisant une caractéristique.',
    "descriptionEn" = 'A starting player other than a Big Guy may be named captain and gains Pro at no extra cost. If the captain leaves the roster, a successor can be appointed during preparation for the next league fixture. Field the captain whenever possible. A captain may only be fired following a stat-reducing injury.', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ruleset" = 'season_3' AND "slug" = 'capitaine';
END
$errata$;
COMMIT;
