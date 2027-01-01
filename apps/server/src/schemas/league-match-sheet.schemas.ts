/**
 * Lot G — Zod schemas pour les routes de feuille de match v2.
 */

import { z } from "zod";

export const addEventSchema = z
  .object({
    offlineBase: z.object({
      sheetId: z.string().min(1).max(128),
      userId: z.string().min(1).max(128),
      revision: z.number().int().nonnegative(),
    }).optional(),
    mutationId: z.string().min(8).max(64).optional(),
    confirmDuplicateOf: z.string().min(1).max(96).optional(),
    kind: z.enum([
      "kickoff",
      "touchdown",
      "casualty",
      "pass_complete",
      "interception",
      "aggression",
      "expulsion",
      "ko",
      "ko_return",
      "crowd_surge",
      "stalling",
      "team_throw",
      "ttm_landing",
      "special_elim",
      "other_elim",
    ]),
    team: z.enum(["home", "away"]).optional().nullable(),
    actorPlayerId: z.string().min(1).optional().nullable(),
    /**
     * Joueur subissant l'action (equipe adverse)… sauf sur `pass_complete`,
     * ou il porte le RECEPTIONNEUR : un coequipier du lanceur. C'est lui qui
     * « Receptionne le ballon a la suite d'une Action de Passe », donc le
     * beneficiaire de la Priere a Nuffle « Reception Etourdissante ».
     */
    targetPlayerId: z.string().min(1).optional().nullable(),
    causeDetail: z.string().max(64).optional().nullable(),
    /**
     * Gravité de la blessure, ou `healed` : élimination annulée par un
     * Apothicaire ou la Régénération — elle compte et rapporte ses PSP, sans
     * laisser de blessure (cf. `HEALED_ELIMINATION`).
     */
    injurySeverity: z
      .enum(["badly_hurt", "mng", "niggling", "stat_loss", "dead", "healed"])
      .optional()
      .nullable(),
    /** Mi-temps de l'evenement (1 ou 2). Fusionne dans meta.half. */
    half: z.number().int().min(1).max(2).optional().nullable(),
    /** Tour de l'evenement (1..16). Fusionne dans meta.turn. */
    turn: z.number().int().min(1).max(16).optional().nullable(),
    meta: z.record(z.string(), z.unknown()).optional().nullable(),
  })
  // Une passe reussie a deux joueurs DISTINCTS : on ne receptionne pas sa
  // propre passe. Sans ce refus, le meme id compterait a la fois la
  // Reussite et la Reception, et doublerait les PSP sous « Reception
  // Etourdissante ».
  .superRefine((v, ctx) => {
    if (v.kind !== "pass_complete") return;
    if (!v.actorPlayerId || !v.targetPlayerId) return;
    if (v.actorPlayerId !== v.targetPlayerId) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["targetPlayerId"],
      message:
        "Le réceptionneur doit être un autre joueur que le lanceur de la passe",
    });
  })
  // A67/A68 — une Sequelle (stat_loss) sans caracteristique visee etait
  // silencieusement droppee a l'application sur le roster. On refuse
  // l'event a la saisie plutot que de perdre la blessure.
  .superRefine((v, ctx) => {
    if (v.injurySeverity !== "stat_loss") return;
    const rawStat =
      v.meta && typeof v.meta === "object"
        ? (v.meta as Record<string, unknown>).stat
        : undefined;
    const stat = typeof rawStat === "string" ? rawStat.toLowerCase() : "";
    if (!["ma", "st", "ag", "pa", "av"].includes(stat)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["meta", "stat"],
        message:
          "Une Séquelle (stat_loss) requiert la caractéristique affectée (meta.stat parmi ma/st/ag/pa/av)",
      });
    }
  });
export type AddEventBody = z.infer<typeof addEventSchema>;

// Prières à Nuffle (coup de pouce 0-3, S2025) : chaque entrée = un jet de
// D16 sur la table des Prières. Les doublons sont relancés à la table,
// donc interdits ici.
const prayerEntrySchema = z.object({
  roll: z.number().int().min(1).max(16),
  prayerId: z.string().max(64).optional().nullable(),
});
const prayersSchema = z
  .array(prayerEntrySchema)
  .max(3, "Maximum 3 Prières à Nuffle par équipe")
  .refine(
    (l) => new Set(l.map((e) => e.roll)).size === l.length,
    "Doublon de jet de D16 : les résultats déjà obtenus se relancent",
  )
  .optional()
  .nullable();

// Journaliers : un slug de poste par rang (`[i]` = journalier `i`), `null`
// pour « laisser le défaut ». Au plus 11 — au-delà, l'équipe n'aligne plus
// aucun joueur de son roster.
const journeymenChoicesSchema = z
  .array(z.string().max(64).nullable())
  .max(11, "Au plus 11 journaliers par équipe")
  .optional()
  .nullable();

export const preMatchSchema = z
  .object({
    base: z.record(z.string(), z.unknown()).optional(),
    contentRevision: z.number().int().nonnegative().optional(),
    weatherTable: z.string().max(64).optional().nullable(),
    weather: z.string().max(64).optional().nullable(),
    popularityHome: z.number().int().min(0).max(20).optional().nullable(),
    popularityAway: z.number().int().min(0).max(20).optional().nullable(),
    forfeitSide: z.enum(["home", "away"]).optional().nullable(),
    /** Toss d'avant-match : côté vainqueur + son choix (engager/recevoir). */
    tossWinner: z.enum(["home", "away"]).optional().nullable(),
    tossChoice: z.enum(["kick", "receive"]).optional().nullable(),
    inducementsHome: z
      .array(z.record(z.string(), z.unknown()))
      .optional()
      .nullable(),
    inducementsAway: z
      .array(z.record(z.string(), z.unknown()))
      .optional()
      .nullable(),
    prayersHome: prayersSchema,
    prayersAway: prayersSchema,
    /**
     * Journaliers — poste de lineman choisi (slug) pour TOUS les journaliers
     * du côté, null = défaut. Forme historique.
     */
    journeymenChoiceHome: z.string().max(64).optional().nullable(),
    journeymenChoiceAway: z.string().max(64).optional().nullable(),
    /**
     * Journaliers — poste de CHAQUE journalier, par rang. Un roster qui
     * offre plusieurs linemen (Orques : Trois-quart Orque / Gobelin) peut
     * ainsi panacher son contingent. `null` sur un rang = repli sur le
     * choix global puis sur le lineman de base. Borné à 11 : on n'aligne
     * jamais plus de 11 journaliers.
     */
    journeymenChoicesHome: journeymenChoicesSchema,
    journeymenChoicesAway: journeymenChoicesSchema,
  })
  .refine(
    (v) => Object.keys(v).some((key) => key !== "base" && key !== "contentRevision"),
    "Au moins un champ d'avant-match requis",
  );
export type PreMatchBody = z.infer<typeof preMatchSchema>;

// Polish — apres-match : override tresorerie, fans, erreurs couteuses,
// achats, MVP.
const MAX_GOLD = 10_000_000;
const sheetSppBonus = z.array(z.object({
  playerId: z.string().min(1),
  spp: z.number().int().min(0).max(20),
})).max(32);

/**
 * Achat post-match. `position` (slug roster) et `staff` (sous-type)
 * sont optionnels : ils permettent de MATERIALISER precisement l'element
 * achete (joueur d'une position donnee / type de staff). A defaut, le
 * serveur tente de resoudre par cout (joueur) ou par libelle (staff).
 */
const purchaseSchema = z.object({
  // `journeyman` = recrutement d'un journalier ayant joué CE match (règle
  // BB : il perd Solitaire, garde ses PSP et l'évolution prise à l'étape 3).
  // `raised_dead` = recrutement GRATUIT du Trois-quart relevé d'entre les
  // morts (Maîtres de la Non-vie) : le serveur force le coût à 0 et
  // redérive tout le reste depuis la feuille.
  kind: z.enum([
    "player",
    "reroll",
    "staff",
    "other",
    "journeyman",
    "raised_dead",
  ]),
  name: z.string().max(120),
  cost: z.number().int().min(0).max(MAX_GOLD),
  position: z.string().max(64).optional().nullable(),
  staff: z
    .enum(["assistant", "cheerleader", "apothecary", "dedicated_fan"])
    .optional()
    .nullable(),
  number: z.number().int().min(1).max(99).optional().nullable(),
  /**
   * `kind: "journeyman"` — id synthétique du journalier recruté
   * (`journeyman-<side>-<n>`). Sert à retrouver ses PSP du match et
   * l'évolution stagée pour lui, et à empêcher un double recrutement.
   */
  journeymanId: z.string().max(64).optional().nullable(),
});

// Évolutions saisies pendant la feuille de match (staging) : appliquées
// aux rosters uniquement à la validation commissaire. Une seule évolution
// par joueur et par match (le tirage random-primary est seedé sur le
// nombre d'avancements pris : plusieurs entrées le fausseraient).
const stagedAdvancementSchema = z
  .object({
    playerId: z.string().min(1).max(64),
    type: z.enum(["primary", "secondary", "random-primary", "characteristic"]),
    skillSlug: z.string().max(64).optional().nullable(),
    category: z.string().max(2).optional().nullable(),
    stat: z.enum(["ma", "st", "ag", "pa", "av"]).optional().nullable(),
    d8: z.number().int().min(1).max(8).optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.type === "characteristic") {
      if (!v.stat)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["stat"],
          message: "stat requise pour une amélioration de caractéristique",
        });
      if (typeof v.d8 !== "number")
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["d8"],
          message: "d8 requis pour une amélioration de caractéristique",
        });
      return;
    }
    if (!v.skillSlug || v.skillSlug.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["skillSlug"],
        message: "skillSlug requis pour une évolution de compétence",
      });
    }
    if (v.type === "random-primary" && !v.category) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["category"],
        message: "category requise pour un tirage aléatoire",
      });
    }
  });

const stagedAdvancementsSchema = z
  .array(stagedAdvancementSchema)
  .max(32)
  .refine(
    (l) => new Set(l.map((e) => e.playerId)).size === l.length,
    "Une seule évolution par joueur et par match",
  )
  .optional()
  .nullable();

export const postMatchSchema = z
  .object({
    base: z.record(z.string(), z.unknown()).optional(),
    contentRevision: z.number().int().nonnegative().optional(),
    motmHome: z.string().min(1).nullable().optional(),
    motmAway: z.string().min(1).nullable().optional(),
    sppBonusHome: sheetSppBonus.optional(),
    sppBonusAway: sheetSppBonus.optional(),
    firedPlayerIdsHome: z.array(z.string().min(1)).max(32).optional(),
    firedPlayerIdsAway: z.array(z.string().min(1)).max(32).optional(),
    winningsHomeManual: z
      .number()
      .int()
      .min(0)
      .max(MAX_GOLD)
      .optional()
      .nullable(),
    winningsAwayManual: z
      .number()
      .int()
      .min(0)
      .max(MAX_GOLD)
      .optional()
      .nullable(),
    dedicatedFansDeltaHome: z
      .number()
      .int()
      .min(-6)
      .max(6)
      .optional()
      .nullable(),
    dedicatedFansDeltaAway: z
      .number()
      .int()
      .min(-6)
      .max(6)
      .optional()
      .nullable(),
    rankingBonusHome: z.number().int().min(-50).max(50).optional().nullable(),
    rankingBonusAway: z.number().int().min(-50).max(50).optional().nullable(),
    sppBonus: z
      .array(
        z.object({
          playerId: z.string().min(1),
          spp: z.number().int().min(0).max(20),
        }),
      )
      .optional()
      .nullable(),
    costlyErrorsHome: z
      .array(
        z.object({
          playerId: z.string().min(1).optional(),
          cost: z.number().int().min(0).max(MAX_GOLD),
          reason: z.string().max(120).optional(),
        }),
      )
      .optional()
      .nullable(),
    costlyErrorsAway: z
      .array(
        z.object({
          playerId: z.string().min(1).optional(),
          cost: z.number().int().min(0).max(MAX_GOLD),
          reason: z.string().max(120).optional(),
        }),
      )
      .optional()
      .nullable(),
    purchasesHome: z.array(purchaseSchema).optional().nullable(),
    purchasesAway: z.array(purchaseSchema).optional().nullable(),
    motmPlayerIds: z.array(z.string().min(1)).max(20).optional(),
    /** Licenciements de fin de match : [teamPlayerId]. */
    firedPlayerIds: z.array(z.string().min(1)).max(32).optional().nullable(),
    /** Évolutions stagées par coach (appliquées à la validation). */
    advancementsHome: stagedAdvancementsSchema,
    advancementsAway: stagedAdvancementsSchema,
  })
  .refine(
    (v) => Object.keys(v).some((key) => key !== "base" && key !== "contentRevision"),
    "Au moins un champ d'apres-match requis",
  );
export type PostMatchBody = z.infer<typeof postMatchSchema>;

/**
 * Maîtres de la Non-vie — « Relever le Mort ». Le coach du côté (ou le
 * commissaire) désigne l'adversaire tué à relever ; `victimId: null` annule
 * le relevé. `position` est le slug du Trois-quart choisi sur une fiche qui
 * en offre plusieurs (Morts-Vivants : Zombie ou Squelette) ; absent ou null
 * = Trois-quart de base. Le serveur vérifie la règle spéciale de l'équipe,
 * l'éligibilité du mort (adversaire, Force ≤ 4, sans Minus) et le poste.
 */
export const raiseDeadSchema = z.object({
  side: z.enum(["home", "away"]),
  victimId: z.string().min(1).max(64).nullable(),
  position: z.string().max(64).optional().nullable(),
});
export type RaiseDeadBody = z.infer<typeof raiseDeadSchema>;

/**
 * Haine (X) — Mot-clé retenu pour un joueur blessé. `keyword: null` retire le
 * choix (retour au premier Mot-clé éligible de celui qui l'a blessé). Le
 * serveur revalide l'entrée contre les candidats DÉRIVÉS de la feuille : ni
 * le joueur ni le Mot-clé ne sont pris sur parole.
 */
export const hateChoicesSchema = z.object({
  choices: z
    .array(
      z.object({
        victimPlayerId: z.string().min(1).max(64),
        keyword: z.string().max(64).nullable(),
      }),
    )
    .min(1, "Au moins un choix requis")
    .max(32)
    .refine(
      (l) => new Set(l.map((e) => e.victimPlayerId)).size === l.length,
      "Un seul Mot-clé haï par joueur",
    ),
});
export type HateChoicesBody = z.infer<typeof hateChoicesSchema>;

/**
 * `POST /pairings/:pairingId/sheet/submit` et `/unsubmit` — `side` désigne le
 * côté quand le coach possède les DEUX équipes (obligatoire alors, sinon
 * déduit et contrôlé contre la propriété). Corps absent = `{}`.
 */
export const sheetSideSchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    side: z.enum(["home", "away"]).optional(),
    contentRevision: z.number().int().nonnegative().optional(),
  }),
);
export type SheetSideBody = z.infer<typeof sheetSideSchema>;

export const validateMatchSheetSchema = z.preprocess(
  (value) => value ?? {},
  z.object({ contentRevision: z.number().int().nonnegative().optional() }),
);
export type ValidateMatchSheetBody = z.infer<typeof validateMatchSheetSchema>;

/** `GET /pairings/:pairingId/sheet?side=` — côté présenté au double propriétaire. */
export const sheetViewQuerySchema = z
  .object({ side: z.enum(["home", "away"]).optional() })
  .passthrough();
export type SheetViewQuery = z.infer<typeof sheetViewQuerySchema>;

/**
 * `POST /pairings/:pairingId/sheet/inducements-done` — ordre d'achat des
 * coups de pouce : le favori signale qu'il a fini ses achats (`done: false`
 * retire la confirmation). `side` désigne l'équipe quand l'appelant en
 * possède deux (ou pour le commissaire) ; corps absent = `{ done: true }`.
 */
export const inducementsDoneSchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    side: z.enum(["home", "away"]).optional(),
    done: z.boolean().default(true),
  }),
);
export type InducementsDoneBody = z.infer<typeof inducementsDoneSchema>;

/**
 * `POST /pairings/:pairingId/sheet` — ouverture de la feuille. `force` : le
 * commissaire l'ouvre malgré une rencontre antérieure encore ouverte
 * (journée reportée) ; ignoré pour un coach. Corps absent = `{}`.
 */
export const createMatchSheetSchema = z.preprocess(
  (v) => v ?? {},
  z.object({ force: z.boolean().optional() }),
);
export type CreateMatchSheetBody = z.infer<typeof createMatchSheetSchema>;

export const invalidateSheetSchema = z.object({
  reason: z.string().max(500).optional(),
  // Deblocage « advancement-consumed » : retire aussi les evolutions
  // consommees apres ce match (opt-in explicite, confirme cote UI).
  removeConsumedAdvancements: z.boolean().optional(),
});
export type InvalidateSheetBody = z.infer<typeof invalidateSheetSchema>;
