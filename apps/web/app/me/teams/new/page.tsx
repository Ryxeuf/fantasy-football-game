"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TemplateTools from "./TemplateTools";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { API_BASE } from "../../../auth-client";
import { apiRequest } from "../../../lib/api-client";
import { useTournamentRulesets } from "../../../lib/tournament-rulesets";
import { TournamentRulesetPdfLink } from "../../../components/TournamentRulesetPdfLink";
import StarPlayerSelector from "../../../components/StarPlayerSelector";
import SkillTooltip from "../components/SkillTooltip";
import SkillAccessBadges from "../components/SkillAccessBadges";
import SpecialRulesBadges from "../../../components/SpecialRulesBadges";
import KeywordChips from "../../../components/KeywordChips";
import RegionalLeaguePicker, {
  type RegionalLeagueOptionView,
} from "../../../components/RegionalLeaguePicker";
import QuantityStepper from "../components/QuantityStepper";
import StaffRow from "../components/StaffRow";
import BuildAdvancementAllocator, {
  type BuildAdvancement,
} from "./BuildAdvancementAllocator";
import TeamLogoPicker from "../components/TeamLogoPicker";
import { uploadTeamLogo } from "../components/team-logo-client";
import { BUILDER_DEFAULTS, readBuilderParams } from "./builder-url-params";
import { defaultBudgetK } from "./default-budget";
import { resolveBuildBudget, type CupBuildRules } from "./build-budget";
import BuildInducementPicker from "./BuildInducementPicker";
import {
  EMPTY_SELECTION,
  clampSelection,
  partitionCloneInducements,
  selectionCostK,
  toBuildRequest,
  type BuildInducementOption,
  type DiscardedInducement,
  type InducementSelection,
} from "./build-inducements";
import { formatStatByLabel } from "../../../lib/format-stats";
import { useLanguage } from "../../../contexts/LanguageContext";
import {
  RULESETS,
  type Ruleset,
  FORMATS,
  type GameFormat,
  getFormatConstraints,
  isLineman,
  isBigGuy,
  bigGuyLimitForRoster,
  countNonLinemen,
  validateFormatSelection,
  defaultStaffConfig,
  dedicatedFansPurchaseCost,
  paidDedicatedFans,
  type RosterStaffConfig,
  getTournamentRosterRules,
  tournamentStarPlayerSppTax,
  validateTournamentSkillPlan,
  maxTwoSkillPlayers,
} from "@bb/game-engine";

type Position = {
  slug: string;
  displayName: string;
  cost: number;
  min: number;
  max: number;
  ma: number;
  st: number;
  ag: number;
  pa: number | null; // null = pas de passe ("-")
  av: number;
  skills: string;
  // Mots-clés (lignée/type du joueur). CSV ; optionnels (serveur pré-feature).
  keywords?: string | null;
  keywordsEn?: string | null;
  // Accès aux compétences (montée de niveau, BB S3). CSV "G,A,S,P,M" ou null
  // (ex: season_2). Optionnels pour rétro-compat avec un serveur pré-E5.
  primarySkills?: string | null;
  secondarySkills?: string | null;
};

type RosterSpecialRule = {
  slug: string;
  name: string;
  description: string;
};

type Roster = {
  slug: string;
  name: string;
  /** Tier (I..IV) — sert à résoudre budget/PSP imposés par une coupe. */
  tier?: string;
  /** Budget par défaut du roster (kpo). */
  budget?: number;
  /**
   * Lot 6.4 — plafond COMBINÉ de Gros Bras servi par la base
   * (`Roster.maxBigGuys`). `null`/absent ⇒ repli sur la table compilée du
   * moteur (`bigGuyLimitForRoster`), qui reste vraie tant que la colonne
   * n'est pas renseignée.
   */
  maxBigGuys?: number | null;
  /** Config staff par format (DB ; défaut dérivé sinon). Coûts en po. */
  staffConfigs?: Record<GameFormat, RosterStaffConfig>;
  /**
   * Ligues régionales ouvertes à ce roster, à trancher à la création.
   * Optionnel : rétro-compat avec un serveur antérieur au choix de Ligue.
   */
  regionalLeagueOptions?: RegionalLeagueOptionView[];
};

/** Règles de composition d'une coupe (Flow B), renvoyées par GET /cup/:id. */
type CupRulesConfig = CupBuildRules & {
  resurrectionMode: boolean;
};

export default function NewTeamBuilder() {
  const { t, language } = useLanguage();
  const router = useRouter();
  // Les valeurs de depart sont celles du rendu SERVEUR : rien ne lit `window`
  // ici. Les parametres d'URL sont appliques dans un effet de montage (cf.
  // `readBuilderParams`), sinon React 18 laisse les `<select>` sur la valeur
  // rendue cote serveur — c'est le bug « le roster de la fiche n'est pas
  // selectionne quand on arrive depuis /teams/[slug] ».
  const [ruleset, setRuleset] = useState<Ruleset>(BUILDER_DEFAULTS.ruleset);
  const [format, setFormat] = useState<GameFormat>(BUILDER_DEFAULTS.format);
  const [rosterId, setRosterId] = useState<string>(BUILDER_DEFAULTS.roster);

  const [name, setName] = useState("");
  // Le logo ne peut pas partir avec `POST /team/build` : le contrat serveur
  // est `POST /team/:id/logo` (binaire brut), donc on garde le fichier ici et
  // on l'envoie une fois l'équipe créée.
  const [logoFile, setLogoFile] = useState<File | null>(null);

  const [teamValue, setTeamValue] = useState(
    () => getFormatConstraints(BUILDER_DEFAULTS.format).startingBudget,
  );

  const [positions, setPositions] = useState<Position[]>([]);
  const [specialRules, setSpecialRules] = useState<RosterSpecialRule[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedStarPlayers, setSelectedStarPlayers] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const [rosters, setRosters] = useState<Roster[]>([]);
  // Ligue régionale choisie. Réinitialisée à chaque changement de roster :
  // les options ne sont pas les mêmes d'un roster à l'autre.
  const [regionalLeague, setRegionalLeague] = useState<string | null>(null);
  const [regionalLeagueTouched, setRegionalLeagueTouched] = useState(false);
  const [loadingRosters, setLoadingRosters] = useState(true);

  // Construction « pour une coupe » (Flow B) : budget + pool imposés.
  const [cupId, setCupId] = useState<string | null>(null);
  // Clone : équipe de base à recopier (compo + staff + stars). Le budget/pool
  // viennent de la coupe (Flow B) ; les advancements de la base ne sont PAS
  // recopiés (chacun repart avec le pool de PSP de la coupe).
  const [fromTeamId, setFromTeamId] = useState<string | null>(null);
  // Compo de base en attente (appliquée quand les positions du roster chargent).
  const baseCountsRef = useRef<{
    roster: string;
    counts: Record<string, number>;
  } | null>(null);
  const [cupRules, setCupRules] = useState<CupRulesConfig | null>(null);
  // Mode « édition avancée » (budget custom + pool de PSP). Forcé en coupe.
  const [advancedMode, setAdvancedMode] = useState(false);
  const [startingPspPool, setStartingPspPool] = useState(0);
  const [buildAdvancements, setBuildAdvancements] = useState<BuildAdvancement[]>(
    [],
  );

  const [rerolls, setRerolls] = useState(0);
  const [cheerleaders, setCheerleaders] = useState(0);
  const [assistants, setAssistants] = useState(0);
  const [apothecary, setApothecary] = useState(false);
  // Aucun fan offert à la construction : le premier Fan Dévoué gratuit est
  // une règle de LIGUE, accordé à l'inscription en ligue (côté serveur).
  const [dedicatedFans, setDedicatedFans] = useState(0);

  // Règlement de tournoi (slug @bb/game-engine, null = aucun — défaut).
  // Impose édition + format + budget d'or + pool de SPP du tier du roster,
  // et les restrictions de Star Players du pack (le serveur re-valide tout).
  const [tournamentRuleset, setTournamentRuleset] = useState<string | null>(
    null,
  );
  // Règlements servis par l'API (édités en admin), plus par le registre du
  // moteur : les fonctions pures ci-dessous prennent la définition en
  // argument, seule sa provenance change.
  const {
    rulesets: availableRulesets,
    bySlug: rulesetsBySlug,
    loading: rulesetsLoading,
  } = useTournamentRulesets();
  const pack = useMemo(
    () => (tournamentRuleset ? (rulesetsBySlug.get(tournamentRuleset) ?? null) : null),
    [tournamentRuleset, rulesetsBySlug],
  );
  const packRules = useMemo(
    () => (pack ? getTournamentRosterRules(pack, rosterId) : null),
    [pack, rosterId],
  );
  // Coût total (po) des Star Players sélectionnés, remonté par le sélecteur —
  // sert à calculer la taxe SPP du règlement.
  const [selectedStarCost, setSelectedStarCost] = useState(0);
  const packStarTax = useMemo(
    () => (pack ? tournamentStarPlayerSppTax(pack, selectedStarCost / 1000) : 0),
    [pack, selectedStarCost],
  );

  // Coups de pouce achetés À LA CRÉATION : seulement pour une coupe qui les
  // vend à l'inscription (mode `build`) ou sous un règlement de tournoi. Le
  // catalogue (prix pour CE roster, plafonds) est servi par le serveur ;
  // `allowed` dit si la section doit apparaître.
  const [inducementOptions, setInducementOptions] = useState<
    BuildInducementOption[]
  >([]);
  const [inducementsAllowed, setInducementsAllowed] = useState(false);
  const [inducementsLoading, setInducementsLoading] = useState(false);
  const [inducementSelection, setInducementSelection] =
    useState<InducementSelection>(EMPTY_SELECTION);
  // Clone : coups de pouce de l'équipe de base, appliqués une fois le
  // catalogue de la coupe chargé ; ceux qu'elle n'autorise pas sont signalés.
  const [pendingBaseInducements, setPendingBaseInducements] = useState<
    ReadonlyArray<{ slug: string; name?: string; quantity: number }> | null
  >(null);
  const [discardedInducements, setDiscardedInducements] = useState<
    DiscardedInducement[]
  >([]);

  // Un règlement choisi force l'édition, le format et le mode avancé
  // (achats de compétences depuis le pool de SPP du pack). Vrai AUSSI en
  // Flow B (coupe) : une coupe à règlement impose le pack à ses équipes, et
  // c'est lui qui décide de l'édition et du format (le serveur refuse tout
  // écart, cf. `team-build-handler`).
  useEffect(() => {
    if (!pack) return;
    setRuleset(pack.edition);
    setFormat(pack.format);
    setAdvancedMode(true);
  }, [pack]);

  // Purge les Star Players bannis (ou tous, si le roster n'y a pas droit)
  // quand un règlement devient actif.
  useEffect(() => {
    if (!pack) return;
    setSelectedStarPlayers((prev) => {
      if (packRules && !packRules.starPlayersAllowed) {
        return prev.length > 0 ? [] : prev;
      }
      const next = prev.filter((s) => !pack.bannedStarPlayers.includes(s));
      return next.length === prev.length ? prev : next;
    });
  }, [pack, packRules]);

  // Contraintes du format (BB11 / Sevens) — pilote budget, nombre de joueurs,
  // non-Linemen, Big Guys, Star Players (source @bb/game-engine).
  const constraints = useMemo(() => getFormatConstraints(format), [format]);

  // Config staff (coûts po + plafonds + apothicaire) du roster × format, issue
  // de la base (admin). Fallback sur le défaut dérivé tant que la liste n'est
  // pas chargée ou pour un roster sans ligne.
  const staff = useMemo<RosterStaffConfig>(() => {
    const fromApi = rosters.find((r) => r.slug === rosterId)?.staffConfigs?.[
      format
    ];
    return fromApi ?? defaultStaffConfig(rosterId, format);
  }, [rosters, rosterId, format]);

  // Options de Ligue régionale du roster courant (API ; vide tant que la
  // liste n'est pas chargée ou face à un serveur pré-feature).
  const regionalLeagueOptions = useMemo<RegionalLeagueOptionView[]>(
    () => rosters.find((r) => r.slug === rosterId)?.regionalLeagueOptions ?? [],
    [rosters, rosterId],
  );

  // Ligue imposée quand le roster n'en a qu'une : on la pose d'office pour
  // que le POST parte complet. Sinon on repart d'un choix vide à chaque
  // changement de roster — mais on CONSERVE un choix encore valide : la
  // liste des rosters peut être rechargée (langue, ruleset, flush tardif
  // des effets sous charge) sans que les options changent, et écraser
  // aveuglément le choix du coach faisait perdre sa Ligue juste après le
  // clic (test flaky en CI).
  useEffect(() => {
    setRegionalLeagueTouched(false);
    setRegionalLeague((prev) => {
      if (regionalLeagueOptions.length === 1) {
        return regionalLeagueOptions[0].slug;
      }
      return prev && regionalLeagueOptions.some((o) => o.slug === prev)
        ? prev
        : null;
    });
  }, [regionalLeagueOptions]);

  const regionalLeagueMissing =
    regionalLeagueOptions.length > 1 && !regionalLeague;

  // Apothicaire disponible selon la config (par roster × format).
  const apothecaryAvailable = staff.apothecaryAllowed;

  // Réaligne le toggle quand le roster/format sélectionné interdit l'apothicaire.
  useEffect(() => {
    if (!staff.apothecaryAllowed) setApothecary(false);
  }, [staff.apothecaryAllowed]);

  // Budget de construction PAR DÉFAUT : `Roster.budget` (base, éditable en
  // admin) pour le BB11, plafond du FORMAT sinon — voir `default-budget.ts`
  // pour pourquoi les deux axes ne se confondent pas.
  const defaultBudgetFor = useCallback(
    (slug: string, fmt: GameFormat): number =>
      defaultBudgetK(rosters.find((r) => r.slug === slug)?.budget, fmt),
    [rosters],
  );

  // Au changement de ROSTER en jeu libre, réaligne le budget sur celui que le
  // roster déclare en base. En coupe ou sous règlement de tournoi, le budget
  // est imposé : on n'y touche pas.
  //
  // `setTeamValue` n'est appelé QUE si la valeur change réellement : cet effet
  // se déclenche à chaque arrivée de la liste des rosters, et une écriture
  // systématique ajouterait une passe de rendu à chaque montage — de quoi
  // rendre instables les tests qui assertent juste après le premier rendu.
  const budgetRosterRef = useRef<string | null>(null);
  useEffect(() => {
    if (cupId || pack) return;
    if (rosters.length === 0) return;
    if (budgetRosterRef.current === rosterId) return;
    budgetRosterRef.current = rosterId;
    const next = defaultBudgetFor(rosterId, format);
    setTeamValue((current) => (current === next ? current : next));
    // `format` volontairement hors deps : le changement de format est géré
    // par l'effet ci-dessous, qui réaligne déjà le budget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cupId, pack, rosterId, rosters, defaultBudgetFor]);

  // Au changement de format (hors montage initial), réaligne le budget par
  // défaut et clampe le staff / star players sur les plafonds du nouveau format.
  const formatMountRef = useRef(true);
  useEffect(() => {
    if (formatMountRef.current) {
      formatMountRef.current = false;
      return;
    }
    // En construction pour une coupe (Flow B) ou sous un règlement de
    // tournoi, le budget est imposé : ne pas le réinitialiser au budget
    // par défaut du format.
    if (!cupId && !pack) {
      const next = defaultBudgetFor(rosterId, format);
      setTeamValue((current) => (current === next ? current : next));
    }
    setRerolls((v) => Math.min(v, staff.maxRerolls));
    setCheerleaders((v) => Math.min(v, staff.maxCheerleaders));
    setAssistants((v) => Math.min(v, staff.maxAssistants));
    setDedicatedFans((v) => Math.min(v, staff.maxDedicatedFans));
    if (!staff.apothecaryAllowed) setApothecary(false);
    if (!constraints.starPlayersAllowed) setSelectedStarPlayers([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, constraints, staff]);

  // Parametres d'URL (`?roster=goblin&ruleset=season_3&format=bb11`) appliques
  // APRES l'hydratation. Les lire dans les initialiseurs `useState` ne suffit
  // pas : sur un chargement complet, le HTML serveur porte les valeurs par
  // defaut et React 18 ne reecrit pas la `value` d'un `<select>` a
  // l'hydratation — le formulaire restait sur « Skaven / Saison 3 ».
  useEffect(() => {
    const params = readBuilderParams(window.location.search);
    if (params.ruleset) setRuleset(params.ruleset);
    if (params.format) setFormat(params.format);
    if (params.roster) setRosterId(params.roster);
    if (params.name) setName(params.name);
    if (params.tournamentRuleset) setTournamentRuleset(params.tournamentRuleset);
    if (params.cupId) setCupId(params.cupId);
    if (params.fromTeamId) setFromTeamId(params.fromTeamId);
    if (params.teamValue !== null) {
      setTeamValue(params.teamValue);
    } else if (params.format) {
      setTeamValue(getFormatConstraints(params.format).startingBudget);
    }
    // Ce basculement n'est pas un changement de format decide par le coach :
    // on rearme le garde de montage pour que l'effet ci-dessus ne rejoue pas
    // le budget par defaut par-dessus un `teamValue` venu de l'URL.
    formatMountRef.current = true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const lang = language === "en" ? "en" : "fr";
    // Passe par le proxy ISR taggé (`/api/builder-rosters`) plutôt qu'un fetch
    // direct vers l'API publique : pas de cache navigateur, fraîcheur pilotée
    // à la demande par le tag `rosters` (édition admin → revalidation).
    fetch(`/api/builder-rosters?lang=${lang}&ruleset=${ruleset}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const rostersList = (data.rosters || []).map(
          (r: {
            slug: string;
            name: string;
            tier?: string;
            budget?: number;
            staffConfigs?: Record<GameFormat, RosterStaffConfig>;
            regionalLeagueOptions?: RegionalLeagueOptionView[];
          }) => ({
            slug: r.slug,
            name: r.name,
            tier: r.tier,
            budget: r.budget,
            staffConfigs: r.staffConfigs,
            // Ligues régionales : le mapping est une liste blanche explicite,
            // tout champ oublié ici disparaît silencieusement du builder.
            regionalLeagueOptions: r.regionalLeagueOptions,
          }),
        );
        setRosters(rostersList);
        setLoadingRosters(false);

        if (rostersList.length > 0) {
          setRosterId((currentRosterId) => {
            const currentRoster = rostersList.find(
              (r: Roster) => r.slug === currentRosterId,
            );
            return currentRoster ? currentRosterId : rostersList[0].slug;
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Erreur lors du chargement des rosters:", err);
        setLoadingRosters(false);
      });
    return () => { cancelled = true; };
  }, [language, ruleset]);

  useEffect(() => {
    // Une réponse du roster par défaut peut arriver après celle du lien partagé.
    let cancelled = false;
    setPositions([]);
    setSpecialRules([]);
    setCounts({});
    const query = ruleset ? `?ruleset=${encodeURIComponent(ruleset)}` : "";
    apiRequest<{
      roster: { positions?: Position[]; specialRules?: RosterSpecialRule[] };
      ruleset: string;
    }>(`/team/rosters/${rosterId}${query}`)
      .then((d) => {
        if (cancelled) return;
        const pos = d.roster.positions || [];
        setPositions(pos);
        setSpecialRules(d.roster.specialRules || []);
        // Clone (fromTeamId) : si une compo de base est en attente pour ce
        // roster, on l'applique (clampée min/max) au lieu du minimum. Sinon
        // on initialise chaque poste à son minimum.
        const base = baseCountsRef.current;
        const useBase = base && base.roster === rosterId;
        const init: Record<string, number> = {};
        pos.forEach((p: Position) => {
          const desired = useBase ? (base!.counts[p.slug] ?? p.min ?? 0) : p.min ?? 0;
          init[p.slug] = Math.max(p.min ?? 0, Math.min(p.max ?? 16, desired));
        });
        setCounts(init);
        if (useBase) baseCountsRef.current = null; // consommé une seule fois
      })
      .catch(() => {
        if (!cancelled) setError(t.teams.errorLoadingRoster);
      });
    return () => { cancelled = true; };
  }, [rosterId, ruleset, t]);

  // Flow B — charge la config de la coupe et force le mode avancé + le ruleset.
  useEffect(() => {
    if (!cupId) return;
    apiRequest<{
      cup: {
        ruleset?: string;
        format?: string;
        tournamentRuleset?: string | null;
        rulesConfig?: CupRulesConfig;
      };
    }>(`/cup/${cupId}`)
      .then((d) => {
        setCupRules(d.cup.rulesConfig ?? null);
        setAdvancedMode(true);
        const cr = d.cup.ruleset;
        if (cr && RULESETS.includes(cr as Ruleset)) setRuleset(cr as Ruleset);
        const cf = d.cup.format;
        if (cf && FORMATS.includes(cf as GameFormat)) setFormat(cf as GameFormat);
        // Coupe à règlement de tournoi : le pack est imposé à l'équipe. Le
        // slug est repris tel quel — c'est l'API des règlements qui dira
        // s'il est connu (et le serveur qui tranchera à la création).
        setTournamentRuleset(d.cup.tournamentRuleset ?? null);
      })
      .catch(() => {
        /* la coupe reste sans config → build libre */
      });
  }, [cupId]);

  // Catalogue des coups de pouce du build. Hors coupe et hors règlement,
  // rien à charger : l'avant-match les vend. Les Star Players choisis font
  // partie de la requête (le plafond « Arme Secrète » en dépend), et un
  // changement de catalogue borne la sélection en cours.
  const selectedStarsKey = selectedStarPlayers.join(",");
  // Requête du catalogue (`null` = rien à charger). Elle sert aussi de CLÉ :
  // le clone n'applique les coups de pouce de la base qu'au catalogue de la
  // requête courante, jamais à celui du roster précédent.
  const inducementQuery = useMemo(() => {
    if (!cupId && !tournamentRuleset) return null;
    const params = new URLSearchParams({ roster: rosterId, ruleset });
    if (regionalLeague) params.set("regionalLeague", regionalLeague);
    if (tournamentRuleset) params.set("tournamentRuleset", tournamentRuleset);
    if (cupId) params.set("cupId", cupId);
    if (selectedStarsKey) params.set("stars", selectedStarsKey);
    return params.toString();
  }, [cupId, tournamentRuleset, rosterId, ruleset, regionalLeague, selectedStarsKey]);
  const [inducementCatalogKey, setInducementCatalogKey] = useState<
    string | null
  >(null);
  useEffect(() => {
    if (!inducementQuery) {
      setInducementsAllowed(false);
      setInducementOptions([]);
      setInducementSelection(EMPTY_SELECTION);
      setInducementCatalogKey(null);
      return;
    }
    let cancelled = false;
    setInducementsLoading(true);
    apiRequest<{ allowed: boolean; inducements: BuildInducementOption[] }>(
      `/team/build-inducements?${inducementQuery}`,
    )
      .then((data) => {
        if (cancelled) return;
        const options = data.allowed ? data.inducements : [];
        setInducementsAllowed(data.allowed);
        setInducementOptions(options);
        setInducementSelection((prev) => clampSelection(prev, options));
        setInducementCatalogKey(inducementQuery);
      })
      .catch(() => {
        if (cancelled) return;
        setInducementsAllowed(false);
        setInducementOptions([]);
      })
      .finally(() => {
        if (!cancelled) setInducementsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inducementQuery]);

  // Clone : une fois le catalogue de la coupe connu (et plus en cours de
  // chargement), les coups de pouce de l'équipe de base qu'il autorise sont
  // repris AU PRIX DE LA COUPE ; les autres sont listés comme écartés.
  useEffect(() => {
    if (!pendingBaseInducements || inducementsLoading) return;
    if (inducementQuery && inducementCatalogKey !== inducementQuery) return;
    const { retained, discarded } = partitionCloneInducements(
      pendingBaseInducements,
      inducementsAllowed ? inducementOptions : [],
    );
    setInducementSelection(retained);
    setDiscardedInducements(discarded);
    setPendingBaseInducements(null);
  }, [
    pendingBaseInducements,
    inducementsLoading,
    inducementsAllowed,
    inducementOptions,
    inducementQuery,
    inducementCatalogKey,
  ]);

  // Budget d'or + pool de PSP IMPOSÉS, toutes sources confondues. La règle
  // (règlement de tournoi > règles de coupe > rien) vit dans un module pur
  // qui reproduit la précédence du serveur : sans ça, une équipe construite
  // depuis une coupe à règlement repartait avec le budget natif du roster et
  // un pool de 0 PSP — donc aucune compétence achetable.
  useEffect(() => {
    const imposed = resolveBuildBudget({
      packRules,
      packStarTax,
      cupRules: cupId ? cupRules : null,
      roster: rosters.find((x) => x.slug === rosterId) ?? null,
    });
    if (!imposed) return;
    setTeamValue((current) =>
      current === imposed.teamValue ? current : imposed.teamValue,
    );
    setStartingPspPool((current) =>
      current === imposed.startingPspPool ? current : imposed.startingPspPool,
    );
  }, [packRules, packStarTax, cupId, cupRules, rosters, rosterId]);

  // Clone — préremplit le builder depuis une équipe de base (compo + staff +
  // stars). Le roster déclenche le chargement des positions qui applique la
  // compo mise en attente dans `baseCountsRef`.
  useEffect(() => {
    if (!fromTeamId) return;
    apiRequest<{
      team: {
        name?: string;
        roster: string;
        players?: Array<{
          position: string;
          dead?: boolean;
          firedAt?: string | null;
        }>;
        starPlayers?: Array<{ slug?: string }>;
        inducements?: Array<{ slug: string; name?: string; quantity: number }>;
        rerolls?: number;
        cheerleaders?: number;
        assistants?: number;
        apothecary?: boolean;
        dedicatedFans?: number;
        leagueFreeFan?: boolean | null;
      };
    }>(`/team/${fromTeamId}`)
      .then(({ team }) => {
        const counts: Record<string, number> = {};
        (team.players || []).forEach((p) => {
          if (p.dead || p.firedAt) return;
          counts[p.position] = (counts[p.position] ?? 0) + 1;
        });
        baseCountsRef.current = { roster: team.roster, counts };
        setRosterId(team.roster);
        setRerolls(team.rerolls ?? 0);
        setCheerleaders(team.cheerleaders ?? 0);
        setAssistants(team.assistants ?? 0);
        setApothecary(Boolean(team.apothecary));
        // La copie reprend les fans PAYÉS de la source : son éventuel fan
        // offert de ligue ne se clone pas (il deviendrait un fan facturé).
        setDedicatedFans(
          paidDedicatedFans(team.dedicatedFans ?? 0, team.leagueFreeFan),
        );
        const cloneStars = (team.starPlayers || [])
          .map((s) => s.slug)
          .filter((s): s is string => Boolean(s));
        setSelectedStarPlayers(cloneStars);
        if ((team.inducements ?? []).length > 0) {
          setPendingBaseInducements(team.inducements ?? []);
        }
        // Le recrutement de Star Players est réservé à l'édition avancée :
        // un clone qui en porte bascule le builder dans ce mode.
        if (cloneStars.length > 0) setAdvancedMode(true);
        if (team.name) setName(`${team.name} (Coupe)`.slice(0, 100));
      })
      .catch(() => {
        /* équipe de base introuvable → build normal */
      });
  }, [fromTeamId]);

  const total = useMemo(
    () =>
      Object.entries(counts).reduce(
        (acc, [k, c]) =>
          acc + (positions.find((p) => p.slug === k)?.cost || 0) * (c || 0),
        0,
      ),
    [counts, positions],
  );
  const totalPlayers = useMemo(
    () => Object.values(counts).reduce((a, b) => a + (b || 0), 0),
    [counts],
  );

  const totalPlayersWithStars = useMemo(
    () => totalPlayers + selectedStarPlayers.length,
    [totalPlayers, selectedStarPlayers],
  );

  // Effectif régulier minimum exigé par le règlement avant tout Star Player
  // (11 pour le NAF WC 2027). `null` = aucune exigence en cours.
  const starsNeedMorePlayers = useMemo(() => {
    if (!pack || pack.minRegularPlayersBeforeStars <= 0) return null;
    if (totalPlayers >= pack.minRegularPlayersBeforeStars) return null;
    return pack.minRegularPlayersBeforeStars;
  }, [pack, totalPlayers]);

  // Le règlement s'applique aussi APRÈS coup : retirer des joueurs sous le
  // minimum rendrait le build invalide, on purge donc la sélection.
  useEffect(() => {
    if (starsNeedMorePlayers === null) return;
    setSelectedStarPlayers((prev) => (prev.length > 0 ? [] : prev));
  }, [starsNeedMorePlayers]);

  // Coûts staff en kpo (la config DB est en po). Le coût de relance inclut
  // déjà le multiplicateur de format (Sevens ×2) côté config.
  const rerollUnitCost = useMemo(
    () => staff.rerollCost / 1000,
    [staff],
  );
  const staffCost = useMemo(
    () =>
      rerolls * rerollUnitCost +
      cheerleaders * (staff.cheerleaderCost / 1000) +
      assistants * (staff.assistantCost / 1000) +
      (apothecary ? staff.apothecaryCost / 1000 : 0) +
      // Équipe neuve : chaque fan se paie (aucun fan offert hors ligue).
      dedicatedFansPurchaseCost(dedicatedFans, staff.dedicatedFanCost / 1000, false),
    [rerolls, rerollUnitCost, cheerleaders, assistants, apothecary, dedicatedFans, staff],
  );
  // Coût des Star Players recrutés, en kpo (le sélecteur remonte des po).
  // Ils sont payés sur le budget de construction : sans eux, le bandeau de
  // résumé annonçait un budget restant qui ne bougeait pas au recrutement.
  // `selectedStarCost` reste sur sa dernière valeur quand le sélecteur est
  // démonté (sortie du mode avancé, format Sevens) : la sélection fait foi.
  const starPlayersCost =
    selectedStarPlayers.length > 0 ? selectedStarCost / 1000 : 0;
  // Coups de pouce achetés à la création, en kpo, au prix servi.
  const inducementsCost = inducementsAllowed
    ? selectionCostK(inducementSelection, inducementOptions)
    : 0;
  // Budget engagé hors Star Players : c'est celui que le sélecteur compare
  // au coût des stars pour savoir ce qui reste recrutable (coups de pouce
  // déjà déduits).
  const budgetBeforeStars = teamValue - total - staffCost - inducementsCost;
  const remainingBudget = budgetBeforeStars - starPlayersCost;

  // Le moteur (pur) attend pa: number avec sentinel 0 = "pas de passe".
  // La DB sert null pour "-" ; on recoalesce à la frontière moteur.
  const enginePositions = useMemo(
    () => positions.map((p) => ({ ...p, pa: p.pa ?? 0 })),
    [positions],
  );

  // Joueurs non-Linemen sélectionnés (postes spécialisés + Gros Bras) et
  // plafond éventuel du format (Sevens = 4).
  const nonLinemenCount = useMemo(
    () => countNonLinemen(enginePositions, counts),
    [enginePositions, counts],
  );
  const nonLinemenFull =
    constraints.maxNonLinemen !== null &&
    nonLinemenCount >= constraints.maxNonLinemen;

  // A36 — Plafond COMBINÉ de Gros Bras (tous types confondus) pour le roster
  // courant. `null` = pas de plafond combiné (s'appuie sur les max par poste).
  const bigGuyLimit = useMemo(() => {
    const fromDb = rosters.find((r) => r.slug === rosterId)?.maxBigGuys;
    return typeof fromDb === "number" ? fromDb : bigGuyLimitForRoster(rosterId);
  }, [rosters, rosterId]);
  const bigGuyCount = useMemo(
    () =>
      positions.reduce(
        (sum, p) => (isBigGuy(p) ? sum + (counts[p.slug] || 0) : sum),
        0,
      ),
    [positions, counts],
  );
  const bigGuyFull = bigGuyLimit !== null && bigGuyCount >= bigGuyLimit;

  // Validation des contraintes de format (hors budget) — réutilise la logique
  // serveur pour une cohérence parfaite entre UI et API.
  const formatValidation = useMemo(
    () =>
      validateFormatSelection({
        format,
        positions: enginePositions,
        counts,
        starPlayerCount: selectedStarPlayers.length,
        rerolls,
        cheerleaders,
        assistants,
        apothecary,
        dedicatedFans,
        // Plafonds + autorisation apothicaire par roster (config DB).
        staffConfig: staff,
      }),
    [format, enginePositions, counts, selectedStarPlayers, rerolls, cheerleaders, assistants, apothecary, dedicatedFans, staff],
  );

  const rulesetLabels: Record<Ruleset, string> = {
    season_2: t.teams.rulesetSeason2 ?? "Saison 2",
    season_3: t.teams.rulesetSeason3 ?? "Saison 3",
  };

  // Plan d'achats de compétences vis-à-vis du règlement de tournoi (quota de
  // joueurs à 2 compétences selon le cumul du roster). Même logique pure que
  // la validation serveur.
  const packPlanValidation = useMemo(() => {
    if (!pack || !packRules) return { valid: true as const, error: undefined };
    return validateTournamentSkillPlan(
      pack,
      packRules,
      buildAdvancements.map((a) => ({
        playerKey: `${a.positionSlug}#${a.ordinal}`,
        type: a.type,
        skillSlug: a.skillSlug,
      })),
      undefined,
      // Chaque Star Player recruté peut retirer un cumul (pack V3.0).
      selectedStarPlayers.length,
    );
  }, [pack, packRules, buildAdvancements, selectedStarPlayers]);

  function change(slug: string, delta: number) {
    setCounts((prev) => {
      const pos = positions.find((p) => p.slug === slug);
      const currentCount = prev[slug] || 0;
      const next = Math.max(
        pos?.min ?? 0,
        Math.min(pos?.max ?? 16, currentCount + delta),
      );
      return { ...prev, [slug]: next };
    });
  }

  async function submit() {
    if (submittingRef.current) return;
    // Le serveur refuse (422) une création sans Ligue quand le roster en a
    // plusieurs : on le dit ici, avant de partir en requête.
    if (regionalLeagueMissing) {
      setRegionalLeagueTouched(true);
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      // S25.5ad — apiRequest unwrap l'enveloppe ApiResponse<T>
      const json = await apiRequest<{
        team: { id: string };
        cost: number;
        budget: number;
        breakdown: { players: number; starPlayers: number; staff: number };
      }>(`/team/build`, {
        method: "POST",
        body: JSON.stringify({
          name,
          roster: rosterId,
          teamValue,
          ...(regionalLeague ? { regionalLeague } : {}),
          ruleset,
          format,
          choices: Object.entries(counts).map(([slug, count]) => ({
            key: slug,
            count,
          })),
          starPlayers: selectedStarPlayers,
          rerolls,
          cheerleaders,
          assistants,
          apothecary,
          dedicatedFans,
          // Règlement de tournoi : le serveur ré-impose budget + pool et
          // applique les restrictions du pack.
          ...(tournamentRuleset ? { tournamentRuleset } : {}),
          // Le serveur refuse les Star Players hors édition avancée / coupe.
          advancedEdition: advancedMode,
          // Mode « édition avancée » / coupe : pool de PSP + améliorations.
          // En Flow B, le serveur ré-impose budget + pool (valeurs ignorées).
          ...(cupId ? { cupId } : {}),
          // Coups de pouce de création : quantités seulement, le serveur
          // tarife et revalide (catalogue effectif, plafonds, budget).
          ...(inducementsAllowed &&
          Object.keys(inducementSelection).length > 0
            ? { inducements: toBuildRequest(inducementSelection) }
            : {}),
          ...(advancedMode || cupId
            ? {
                startingPspPool,
                advancements: buildAdvancements.length > 0 ? buildAdvancements : undefined,
              }
            : {}),
        }),
      });
      if (logoFile) {
        // Non bloquant : l'équipe existe déjà, un échec d'upload ne doit pas
        // faire échouer la création. Le coach pourra réessayer sur la fiche.
        try {
          await uploadTeamLogo(json.team.id, logoFile);
        } catch (e: unknown) {
          toast.error(
            e instanceof Error
              ? `Équipe créée, mais le logo n'a pas pu être envoyé : ${e.message}`
              : "Équipe créée, mais le logo n'a pas pu être envoyé",
          );
        }
      }
      toast.success(t.teams.teamCreatedToast);
      // Flow B : retour vers la coupe (équipe auto-inscrite) ; sinon fiche équipe.
      router.push(cupId ? `/cups/${cupId}` : `/me/teams/${json.team.id}`);
    } catch (e: any) {
      const message = e?.message || t.teams.error;
      setError(message);
      toast.error(message);
      submittingRef.current = false;
      setSaving(false);
    }
  }

  /**
   * Règlement IMPOSÉ mais introuvable côté client : le règlement a été
   * désactivé en admin (la liste publique ne sert que les règlements
   * proposables) ou l'appel a échoué (`fetchTournamentRulesets` rend `[]`).
   *
   * Sans garde, `resolveBuildBudget` retombait alors sur la branche « coupe »
   * — budget natif du roster (1 000 kpo) et pool de 0 PSP, donc aucune
   * compétence achetable — SANS rien dire, et le serveur refusait ensuite
   * l'équipe. C'est exactement le symptôme rapporté sur une coupe World Cup.
   * On le dit, et on bloque la création plutôt que de laisser construire une
   * équipe inutilisable.
   */
  const packUnresolved =
    Boolean(tournamentRuleset) && !pack && !rulesetsLoading;

  const isTeamValid =
    formatValidation.valid &&
    remainingBudget >= 0 &&
    packPlanValidation.valid &&
    !packUnresolved &&
    // Plusieurs Ligues ouvertes ⇒ le choix est OBLIGATOIRE : le serveur
    // refuse (422) une création sans Ligue, autant bloquer le bouton.
    !regionalLeagueMissing &&
    (!pack || Boolean(packRules));

  const incLabel = (label: string) =>
    t.teams.increaseLabel.replace("{label}", label);
  const decLabel = (label: string) =>
    t.teams.decreaseLabel.replace("{label}", label);

  return (
    <div className="w-full pb-32 md:pb-8">
      {/* Sticky summary bar — visible across scroll on all breakpoints */}
      <div
        className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-gray-200 shadow-sm"
        role="region"
        aria-label={t.teams.summaryTitle}
      >
        <div className="px-4 py-3 md:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 md:gap-6 min-w-0 flex-1 overflow-x-auto">
              <SummaryMetric
                label={t.teams.budgetShort}
                value={`${remainingBudget}${t.teams.kpo}`}
                tone={remainingBudget < 0 ? "danger" : "success"}
                testId="remaining-budget"
              />
              <SummaryMetric
                label={t.teams.playersShort}
                value={`${totalPlayersWithStars}/${constraints.maxPlayers}`}
                tone={
                  totalPlayersWithStars < constraints.minPlayers ||
                  totalPlayersWithStars > constraints.maxPlayers
                    ? "danger"
                    : "success"
                }
              />
              <SummaryMetric
                label={t.teams.staffCost}
                value={`${staffCost}${t.teams.kpo}`}
                tone="neutral"
                testId="staff-cost-summary"
                className="hidden sm:flex"
              />
              <SummaryMetric
                label={t.teams.playersCost}
                value={`${total}${t.teams.kpo}`}
                tone="neutral"
                className="hidden md:flex"
              />
              {starPlayersCost > 0 && (
                <SummaryMetric
                  label="⭐ Stars"
                  value={`${starPlayersCost}${t.teams.kpo}`}
                  tone="neutral"
                  testId="star-players-cost-summary"
                  className="hidden sm:flex"
                />
              )}
              {inducementsCost > 0 && (
                <SummaryMetric
                  label="🎁 Coups de pouce"
                  value={`${inducementsCost}${t.teams.kpo}`}
                  tone="neutral"
                  testId="inducements-cost-summary"
                  className="hidden sm:flex"
                />
              )}
            </div>
            <button
              data-testid="create-team-submit"
              className="shrink-0 min-h-[44px] px-4 md:px-6 py-2 bg-emerald-600 text-white rounded-lg font-semibold text-sm md:text-base disabled:bg-gray-300 disabled:cursor-not-allowed hover:bg-emerald-700 active:bg-emerald-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 inline-flex items-center justify-center gap-2"
              onClick={submit}
              disabled={!isTeamValid || saving}
              aria-busy={saving}
            >
              {saving && (
                <span
                  aria-hidden="true"
                  className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin"
                />
              )}
              {saving ? t.teams.creatingTeamButton : t.teams.createTeamButton}
            </button>
          </div>

          {/* Validity hint line (compact on mobile) */}
          <div className="mt-2 text-xs md:text-sm" aria-live="polite">
            {remainingBudget < 0 && (
              <span className="text-red-600" data-testid="hint-budget">
                ⚠️ {t.teams.budgetExceeded.replace("{amount}", String(-remainingBudget))}
              </span>
            )}
            {remainingBudget >= 0 && !formatValidation.valid && (
              <span className="text-red-600" data-testid="hint-format">
                ⚠️ {formatValidation.error}
              </span>
            )}
            {remainingBudget >= 0 &&
              formatValidation.valid &&
              regionalLeagueMissing && (
                <span
                  className="text-red-600"
                  data-testid="hint-regional-league"
                >
                  ⚠️{" "}
                  {t.teams.regionalLeagueRequired ??
                    "Choisis une Ligue régionale pour continuer"}
                </span>
              )}
            {isTeamValid && (
              <span className="text-emerald-700">
                ✅{" "}
                {t.teams.validTeam
                  .replace("{players}", totalPlayers.toString())
                  .replace("{stars}", selectedStarPlayers.length.toString())}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 md:py-6 space-y-5 md:space-y-6 max-w-6xl mx-auto">
        <h1 className="text-xl md:text-2xl font-bold text-gray-900">
          {t.teams.createTeamTitle}
        </h1>
        {!cupId && !tournamentRuleset && positions.length > 0 && (
          <TemplateTools key={[rosterId, ruleset, format].join("/")} en={language === "en"}
            advanced={advancedMode}
            conflict={({ counts: next }) => {
              if (Object.values(next).reduce((a,b) => a+b, 0) + selectedStarPlayers.length > constraints.maxPlayers) return "stars";
              if (constraints.maxNonLinemen !== null && countNonLinemen(enginePositions, next) > constraints.maxNonLinemen) return "specialists";
              if (bigGuyLimit != null && positions.reduce((sum,p) => sum + (isBigGuy(p) ? next[p.slug] : 0), 0) > bigGuyLimit) return "bigGuys";
              if (buildAdvancements.some(a => (next[a.positionSlug] ?? 0) <= a.ordinal)) return "advancements";
            }}
            positions={positions} limits={{ ...staff, maxPlayers: constraints.maxPlayers }}
            data={{ roster: rosterId, ruleset, format, counts, rerolls, assistants, cheerleaders, dedicatedFans, apothecary }}
            apply={draft => {
              setCounts(draft.counts);
              setRerolls(draft.rerolls);
              setAssistants(draft.assistants);
              setCheerleaders(draft.cheerleaders);
              setDedicatedFans(draft.dedicatedFans);
              setApothecary(draft.apothecary);
            }}
          />
        )}

        {error && (
          <p
            data-testid="team-builder-error"
            className="text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 text-sm"
            role="alert"
          >
            {error}
          </p>
        )}

        {/* Team basics */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 md:p-5 space-y-4">
          <div>
            <label
              htmlFor="team-name"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              {t.teams.teamName}
            </label>
            <input
              id="team-name"
              data-testid="team-name-input"
              className="w-full min-h-[44px] border border-gray-300 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              placeholder={t.teams.teamNamePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </div>

          <TeamLogoPicker
            roster={rosterId}
            teamName={name}
            file={logoFile}
            onChange={setLogoFile}
            disabled={saving}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="format"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t.teams.formatLabel ?? "Format"}
              </label>
              <select
                id="format"
                data-testid="format-select"
                className="w-full min-h-[44px] border border-gray-300 rounded-lg px-3 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-amber-50 disabled:text-amber-900 disabled:cursor-not-allowed"
                value={format}
                onChange={(e) => setFormat(e.target.value as GameFormat)}
                disabled={Boolean(cupId) || Boolean(pack)}
              >
                {FORMATS.map((value) => (
                  <option key={value} value={value}>
                    {value === "sevens"
                      ? (t.teams.formatSevens ?? "Blood Bowl à Sept")
                      : (t.teams.formatBB11 ?? "Blood Bowl à 11")}
                  </option>
                ))}
              </select>
              {cupId && (
                <p className="text-xs text-amber-700 mt-1">🔒 Imposé par la coupe</p>
              )}
              {!cupId && pack && (
                <p className="text-xs text-amber-700 mt-1">
                  {t.teams.tournamentRulesetLockedHint}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="ruleset"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t.teams.rulesetLabel}
              </label>
              <select
                id="ruleset"
                data-testid="ruleset-select"
                className="w-full min-h-[44px] border border-gray-300 rounded-lg px-3 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-amber-50 disabled:text-amber-900 disabled:cursor-not-allowed"
                value={ruleset}
                onChange={(e) => setRuleset(e.target.value as Ruleset)}
                disabled={Boolean(cupId) || Boolean(pack)}
              >
                {RULESETS.map((value) => (
                  <option key={value} value={value}>
                    {rulesetLabels[value]}
                  </option>
                ))}
              </select>
              {cupId && (
                <p className="text-xs text-amber-700 mt-1">🔒 Imposé par la coupe</p>
              )}
              {!cupId && pack && (
                <p className="text-xs text-amber-700 mt-1">
                  {t.teams.tournamentRulesetLockedHint}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="tournament-ruleset"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t.teams.tournamentRulesetLabel}
              </label>
              <select
                id="tournament-ruleset"
                data-testid="tournament-ruleset-select"
                className="w-full min-h-[44px] border border-gray-300 rounded-lg px-3 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-amber-50 disabled:text-amber-900 disabled:cursor-not-allowed"
                value={tournamentRuleset ?? ""}
                onChange={(e) => {
                  const next = e.target.value || null;
                  setTournamentRuleset(next);
                  if (!next) {
                    // Retour aux règles standard : budget par défaut du
                    // format, pool remis à zéro (le mode avancé reste au
                    // choix du coach).
                    setTeamValue(constraints.startingBudget);
                    setStartingPspPool(0);
                  }
                }}
                disabled={Boolean(cupId)}
              >
                <option value="">{t.teams.tournamentRulesetNone}</option>
                {availableRulesets.map(({ slug, definition }) => (
                  <option key={slug} value={slug}>
                    {definition.nameFr}
                  </option>
                ))}
              </select>
              {cupId && (
                <p className="text-xs text-amber-700 mt-1">🔒 Imposé par la coupe</p>
              )}
            </div>

            <div>
              <label
                htmlFor="roster"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t.teams.roster}
              </label>
              <select
                id="roster"
                data-testid="roster-select"
                className="w-full min-h-[44px] border border-gray-300 rounded-lg px-3 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                value={rosterId}
                onChange={(e) => setRosterId(e.target.value)}
                disabled={loadingRosters}
              >
                {loadingRosters ? (
                  <option value="">{t.common.loading}</option>
                ) : (
                  rosters.map((roster) => (
                    <option key={roster.slug} value={roster.slug}>
                      {roster.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Ligue régionale : ce qu'elle débloque (Star Players, Coups de
                Pouce) dépend du roster, d'où sa place juste après. */}
            <RegionalLeaguePicker
              options={regionalLeagueOptions}
              value={regionalLeague}
              onChange={(slug) => {
                setRegionalLeague(slug);
                setRegionalLeagueTouched(false);
              }}
              showRequiredHint={regionalLeagueTouched}
              disabled={loadingRosters}
            />

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t.teams.teamValue}
              </label>
              {cupId || pack ? (
                <div
                  className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
                  data-testid={cupId ? "cup-locked-budget" : "pack-locked-budget"}
                >
                  <span className="text-xs text-amber-800">
                    {/* Une coupe à règlement délègue budget ET pool au pack
                        (précédence serveur) : le dire, sinon le coach cherche
                        un budget de coupe qui ne s'applique pas. */}
                    {pack
                      ? t.teams.tournamentRulesetLockedBudget
                      : "🔒 Budget imposé par la coupe"}
                  </span>
                  <span className="text-base font-semibold text-amber-900 tabular-nums">
                    {teamValue}
                    {t.teams.kpo}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    {/* Budget saisissable au clavier : les boutons ± sont
                        un raccourci par tranche de 50k po, mais toute
                        valeur entière de 100 à 2000k po est acceptée. */}
                    <QuantityStepper
                      value={teamValue}
                      min={100}
                      max={2000}
                      step={50}
                      onChange={setTeamValue}
                      label={t.teams.teamValue}
                      decrementAriaLabel={decLabel(t.teams.teamValue)}
                      incrementAriaLabel={incLabel(t.teams.teamValue)}
                      size="md"
                      editable
                      valueInputTestId="team-value-input"
                    />
                    <span className="text-base font-semibold text-gray-900 tabular-nums">
                      {t.teams.kpo}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Saisis librement le budget disponible (100 à 2000
                    {t.teams.kpo}) ; les boutons ± avancent de 50
                    {t.teams.kpo}.
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="mt-3" data-testid="builder-special-rules">
            <div className="text-sm font-medium text-gray-700 mb-1">
              {t.teams.specialRules ?? "Règles spéciales"}
            </div>
            <SpecialRulesBadges rules={specialRules} />
          </div>

          <p
            className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-2"
            data-testid="format-constraints-hint"
          >
            {format === "sevens"
              ? `Blood Bowl à Sept — ${constraints.startingBudget}${t.teams.kpo} · ${constraints.minPlayers}–${constraints.maxPlayers} joueurs · max ${constraints.maxNonLinemen} non-Linemen · relances ×${constraints.rerollCostMultiplier} · sans Star Players`
              : `Blood Bowl à 11 — ${constraints.startingBudget}${t.teams.kpo} · ${constraints.minPlayers}–${constraints.maxPlayers} joueurs`}
          </p>

          {/* Règlement IMPOSÉ mais introuvable : on le DIT. Le silence
              renvoyait le coach vers le budget natif du roster et un pool de
              0 PSP, pour une équipe que l'inscription refuserait ensuite. */}
          {packUnresolved && (
            <p
              data-testid="pack-unresolved"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
            >
              Le règlement de tournoi imposé (<code>{tournamentRuleset}</code>)
              est introuvable : ses budgets et son pool de PSP ne peuvent pas
              être appliqués. Rechargez la page ; si le problème persiste,
              prévenez le commissaire — le règlement a pu être désactivé.
            </p>
          )}

          {/* Règlement de tournoi : règles imposées au roster sélectionné. */}
          {pack && (
            <div
              className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3 space-y-1"
              data-testid="tournament-ruleset-info"
            >
              <div className="font-semibold">
                🏆 {pack.shortLabel} ({pack.version})
              </div>
              <TournamentRulesetPdfLink slug={pack.slug} />
              {packRules ? (
                <ul className="list-disc list-inside space-y-0.5">
                  <li>
                    Budget d&apos;or imposé : {packRules.goldBudget}
                    {t.teams.kpo} · budget de compétences :{" "}
                    {packRules.sppBudget} SPP
                    {packStarTax > 0 && (
                      <>
                        {" "}
                        (
                        {t.teams.tournamentRulesetStarTax.replace(
                          "{tax}",
                          String(packStarTax),
                        )}
                        )
                      </>
                    )}
                  </li>
                  <li>
                    Cumul de compétences :{" "}
                    {packRules.skillStacking === "none"
                      ? "1 compétence max par joueur"
                      : `2 compétences sur ${maxTwoSkillPlayers(packRules.skillStacking)} joueur${maxTwoSkillPlayers(packRules.skillStacking) > 1 ? "s" : ""} max`}
                    {(pack.stackReductionPerStarPlayer ?? 0) > 0 &&
                      packRules.starPlayersAllowed &&
                      " — chaque Star Player recruté retire un cumul"}
                  </li>
                  <li>
                    Star Players :{" "}
                    {packRules.starPlayersAllowed
                      ? `autorisés (hors bannis du règlement), à partir de ${pack.minRegularPlayersBeforeStars} joueurs réguliers`
                      : "interdits pour ce roster"}
                  </li>
                  <li>
                    Compétences Élite : +{pack.skillCosts.eliteSurcharge} PSP
                    par compétence Élite (Blocage, Esquive, Châtaigne, Garde).
                  </li>
                  <li>
                    Résurrection : aucun SPP gagné en jeu, blessures non
                    conservées entre les matchs. Or et SPP non dépensés à la
                    création perdus.
                  </li>
                </ul>
              ) : (
                <p className="text-red-700" data-testid="pack-roster-forbidden">
                  {t.teams.tournamentRulesetRosterForbidden}
                </p>
              )}
            </div>
          )}

          {/* Mode « édition avancée » : pool de PSP + améliorations au build.
              Forcé et verrouillé (valeurs de la coupe) en Flow B. */}
          <div className="mt-3">
            {!cupId && !pack && (
              // Même interrupteur que l'apothicaire : la case à cocher native
              // jurait avec le reste du builder.
              <label
                htmlFor="builder-advanced-toggle"
                className="mb-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 transition-colors hover:bg-gray-100"
              >
                <div className="min-w-0">
                  <div className="font-medium text-gray-900">
                    Édition avancée
                  </div>
                  <div className="text-xs text-gray-600">
                    Budget personnalisé, pool de PSP et recrutement de Star
                    Players.
                  </div>
                </div>
                <input
                  id="builder-advanced-toggle"
                  data-testid="builder-advanced-toggle"
                  type="checkbox"
                  role="switch"
                  aria-checked={advancedMode}
                  aria-label="Édition avancée"
                  className="sr-only peer"
                  checked={advancedMode}
                  onChange={(e) => {
                    setAdvancedMode(e.target.checked);
                    if (!e.target.checked) {
                      setStartingPspPool(0);
                      setBuildAdvancements([]);
                      // Les Star Players ne sont recrutables qu'en édition
                      // avancée : on purge la sélection en décochant.
                      setSelectedStarPlayers([]);
                    }
                  }}
                />
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 peer-focus-visible:ring-offset-2 ${
                    advancedMode ? "bg-emerald-600" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      advancedMode ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </span>
              </label>
            )}

            {(advancedMode || cupId) && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-sm text-gray-700">Pool de PSP :</label>
                  {cupId || pack ? (
                    <span
                      className="text-sm font-semibold text-amber-900"
                      data-testid="builder-psp-pool-locked"
                    >
                      🔒 {startingPspPool}
                      {pack && packStarTax > 0 && (
                        <span className="font-normal text-amber-700">
                          {" "}
                          (
                          {t.teams.tournamentRulesetStarTax.replace(
                            "{tax}",
                            String(packStarTax),
                          )}
                          )
                        </span>
                      )}
                    </span>
                  ) : (
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={startingPspPool}
                      onChange={(e) =>
                        setStartingPspPool(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-24 border border-gray-300 rounded-lg px-2 py-1 text-sm"
                      data-testid="builder-psp-pool-input"
                    />
                  )}
                </div>
                <BuildAdvancementAllocator
                  ruleset={ruleset}
                  positions={positions}
                  counts={counts}
                  pool={startingPspPool}
                  value={buildAdvancements}
                  onChange={setBuildAdvancements}
                  // Le règlement de tournoi impose son barème PSP (1re/2e
                  // compétence, surcoût Élite) et son quota de joueurs
                  // autorisés à cumuler 2 compétences.
                  pack={pack}
                  packRules={packRules}
                  starPlayerCount={selectedStarPlayers.length}
                />
                {!packPlanValidation.valid && (
                  <p
                    className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2"
                    data-testid="pack-skill-plan-error"
                  >
                    {packPlanValidation.error}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Position picker: table on desktop, cards on mobile */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 px-1">
            <h2 className="text-lg font-semibold text-gray-900">
              {t.teams.availablePositions}
            </h2>
            {/* A36 — compteur de Gros Bras (uniquement si l'équipe a un
                plafond combiné). */}
            {bigGuyLimit !== null && (
              <span
                data-testid="big-guy-counter"
                className={`shrink-0 text-sm font-semibold tabular-nums rounded-full px-3 py-1 border ${
                  bigGuyFull
                    ? "bg-amber-50 border-amber-300 text-amber-700"
                    : "bg-gray-50 border-gray-200 text-gray-700"
                }`}
              >
                Gros Bras : {bigGuyCount}/{bigGuyLimit}
              </span>
            )}
          </div>

          {bigGuyLimit !== null && bigGuyFull && (
            <p
              data-testid="big-guy-limit-reached"
              className="px-1 text-xs text-amber-700"
              role="status"
            >
              ⚠️ Cette équipe ne peut aligner que {bigGuyLimit} Gros Bras maximum.
            </p>
          )}

          {/* Mobile cards */}
          <ul className="md:hidden space-y-2" role="list">
            {positions.map((p) => {
              const count = counts[p.slug] || 0;
              const cannotAfford = total + staffCost + starPlayersCost + p.cost > teamValue;
              const atMax = count >= (p.max || 16);
              return (
                <li
                  key={p.slug}
                  className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-semibold text-gray-900 text-base truncate">
                          {p.displayName}
                        </h3>
                        <span className="shrink-0 text-sm font-semibold text-emerald-700 tabular-nums">
                          {p.cost}
                          {t.teams.kpo}
                        </span>
                      </div>
                      <KeywordChips
                        keywords={language === "fr" ? p.keywords : p.keywordsEn}
                        className="mt-1"
                      />
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600">
                        <Stat label="MA" value={p.ma} />
                        <Stat label="ST" value={p.st} />
                        <Stat label="AG" value={p.ag} />
                        <Stat label="PA" value={p.pa} />
                        <Stat label="AV" value={p.av} />
                        <span className="text-gray-500">
                          {p.min}–{p.max}
                        </span>
                      </div>
                      {p.skills && (
                        <div className="mt-2">
                          <SkillTooltip
                            skillsString={p.skills}
                            position={p.slug}
                            className="text-xs"
                          />
                        </div>
                      )}
                      <SkillAccessBadges
                        primary={p.primarySkills}
                        secondary={p.secondarySkills}
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-sm text-gray-600">
                      {t.teams.quantity}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        data-testid={`position-remove-${p.slug}`}
                        type="button"
                        aria-label={`${t.teams.removePlayer} ${p.displayName}`}
                        onClick={() => change(p.slug, -1)}
                        disabled={count <= (p.min || 0)}
                        className="h-11 w-11 rounded-lg border border-gray-300 bg-white font-semibold text-lg text-gray-700 active:bg-gray-200 hover:bg-gray-100 disabled:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        −
                      </button>
                      <span
                        className="min-w-[2.5rem] text-center font-semibold text-lg tabular-nums"
                        aria-live="polite"
                      >
                        {count}
                      </span>
                      <button
                        data-testid={`position-add-${p.slug}`}
                        type="button"
                        aria-label={`${t.teams.addPlayer} ${p.displayName}`}
                        onClick={() => change(p.slug, 1)}
                        disabled={atMax || cannotAfford || (nonLinemenFull && !isLineman(p)) || (bigGuyFull && isBigGuy(p))}
                        className="h-11 w-11 rounded-lg border border-emerald-600 bg-emerald-600 font-semibold text-lg text-white active:bg-emerald-800 hover:bg-emerald-700 disabled:bg-gray-200 disabled:border-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop table */}
          <div className="hidden md:block rounded-xl border border-gray-200 bg-white overflow-hidden">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.position}
                  </th>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.cost}
                  </th>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.min}
                  </th>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.max}
                  </th>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.skills}
                  </th>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.quantity}
                  </th>
                  <th className="text-left p-3 font-medium text-gray-700">
                    {t.teams.actions}
                  </th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => {
                  const count = counts[p.slug] || 0;
                  const cannotAfford = total + staffCost + starPlayersCost + p.cost > teamValue;
                  const atMax = count >= (p.max || 16);
                  return (
                    <tr
                      key={p.slug}
                      className="odd:bg-white even:bg-gray-50 border-t border-gray-100"
                    >
                      <td className="p-3 font-medium">
                        <div>{p.displayName}</div>
                        <KeywordChips
                          keywords={language === "fr" ? p.keywords : p.keywordsEn}
                          className="mt-1"
                        />
                      </td>
                      <td className="p-3 tabular-nums">
                        {p.cost}
                        {t.teams.kpo}
                      </td>
                      <td className="p-3 tabular-nums">{p.min}</td>
                      <td className="p-3 tabular-nums">{p.max}</td>
                      <td className="p-3">
                        <SkillTooltip
                          skillsString={p.skills}
                          position={p.slug}
                          className="text-xs"
                        />
                        <SkillAccessBadges
                          primary={p.primarySkills}
                          secondary={p.secondarySkills}
                        />
                      </td>
                      <td className="p-3 font-semibold tabular-nums">{count}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <button
                            data-testid={`position-remove-${p.slug}`}
                            type="button"
                            aria-label={`${t.teams.removePlayer} ${p.displayName}`}
                            className="h-9 w-9 rounded-lg border border-gray-300 bg-white font-semibold text-gray-700 hover:bg-gray-100 disabled:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            onClick={() => change(p.slug, -1)}
                            disabled={count <= (p.min || 0)}
                          >
                            −
                          </button>
                          <button
                            data-testid={`position-add-${p.slug}`}
                            type="button"
                            aria-label={`${t.teams.addPlayer} ${p.displayName}`}
                            className="h-9 w-9 rounded-lg border border-emerald-600 bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:bg-gray-200 disabled:border-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                            onClick={() => change(p.slug, 1)}
                            disabled={atMax || cannotAfford || (nonLinemenFull && !isLineman(p)) || (bigGuyFull && isBigGuy(p))}
                          >
                            +
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Staff section */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 md:p-5 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold text-gray-900">
              {t.teams.teamStaff ?? "Staff"}
            </h2>
            <span
              className="text-sm text-gray-600 tabular-nums"
              data-testid="staff-cost"
            >
              {t.teams.staffCost} : {staffCost}
              {t.teams.kpo}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <StaffRow
              label={t.teams.rerolls}
              unitCost={`${rerollUnitCost}${t.teams.kpo}`}
              testId="staff-rerolls"
            >
              <QuantityStepper
                value={rerolls}
                min={0}
                max={staff.maxRerolls}
                onChange={setRerolls}
                label={t.teams.rerolls}
                decrementAriaLabel={decLabel(t.teams.rerolls)}
                incrementAriaLabel={incLabel(t.teams.rerolls)}
                decrementTestId="staff-rerolls-dec"
                incrementTestId="staff-rerolls-inc"
                valueTestId="staff-rerolls-value"
              />
            </StaffRow>

            <StaffRow
              label={t.teams.cheerleaders}
              unitCost={`${staff.cheerleaderCost / 1000}${t.teams.kpo}`}
              testId="staff-cheerleaders"
            >
              <QuantityStepper
                value={cheerleaders}
                min={0}
                max={staff.maxCheerleaders}
                onChange={setCheerleaders}
                label={t.teams.cheerleaders}
                decrementAriaLabel={decLabel(t.teams.cheerleaders)}
                incrementAriaLabel={incLabel(t.teams.cheerleaders)}
                decrementTestId="staff-cheerleaders-dec"
                incrementTestId="staff-cheerleaders-inc"
                valueTestId="staff-cheerleaders-value"
              />
            </StaffRow>

            <StaffRow
              label={t.teams.assistants}
              unitCost={`${staff.assistantCost / 1000}${t.teams.kpo}`}
              testId="staff-assistants"
            >
              <QuantityStepper
                value={assistants}
                min={0}
                max={staff.maxAssistants}
                onChange={setAssistants}
                label={t.teams.assistants}
                decrementAriaLabel={decLabel(t.teams.assistants)}
                incrementAriaLabel={incLabel(t.teams.assistants)}
                decrementTestId="staff-assistants-dec"
                incrementTestId="staff-assistants-inc"
                valueTestId="staff-assistants-value"
              />
            </StaffRow>

            <StaffRow
              label={t.teams.dedicatedFans}
              unitCost={`${staff.dedicatedFanCost / 1000}${t.teams.kpo}`}
              hint={t.teams.dedicatedFansBuildHint}
              testId="staff-dedicated-fans"
            >
              <QuantityStepper
                value={dedicatedFans}
                min={0}
                max={staff.maxDedicatedFans}
                onChange={setDedicatedFans}
                label={t.teams.dedicatedFans}
                decrementAriaLabel={decLabel(t.teams.dedicatedFans)}
                incrementAriaLabel={incLabel(t.teams.dedicatedFans)}
                decrementTestId="staff-dedicated-fans-dec"
                incrementTestId="staff-dedicated-fans-inc"
                valueTestId="staff-dedicated-fans-value"
              />
            </StaffRow>

            <label
              htmlFor="staff-apothecary-input"
              className={`sm:col-span-2 flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 bg-gray-50 transition-colors ${
                apothecaryAvailable
                  ? "cursor-pointer hover:bg-gray-100"
                  : "opacity-50 cursor-not-allowed"
              }`}
            >
              <div className="min-w-0">
                <div className="font-medium text-gray-900">
                  {t.teams.apothecary}
                </div>
                <div className="text-xs text-gray-600">
                  {staff.apothecaryCost / 1000}{t.teams.kpo} · {t.teams.apothecaryHelp}
                </div>
                {!staff.apothecaryAllowed && (
                  <div
                    data-testid="apothecary-forbidden-roster"
                    className="text-xs text-red-600 mt-1"
                  >
                    Indisponible pour cette équipe
                  </div>
                )}
              </div>
              <input
                id="staff-apothecary-input"
                data-testid="staff-apothecary"
                type="checkbox"
                role="switch"
                aria-checked={apothecary}
                aria-label={t.teams.apothecary}
                disabled={!apothecaryAvailable}
                className="sr-only peer"
                checked={apothecary}
                onChange={(e) => setApothecary(e.target.checked)}
              />
              <span
                aria-hidden="true"
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 peer-focus-visible:ring-offset-2 ${
                  apothecary ? "bg-emerald-600" : "bg-gray-300"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    apothecary ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </span>
            </label>
          </div>
        </div>

        {/* Recrutement de Star Players : réservé au mode « Édition avancée »
            (la coupe force ce mode). Hors mode avancé, un hint explique
            comment débloquer la section. */}
        {pack && packRules && !packRules.starPlayersAllowed && (
          <p
            data-testid="pack-star-players-forbidden"
            className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-2"
          >
            {t.teams.tournamentRulesetNoStars}
          </p>
        )}
        {constraints.starPlayersAllowed &&
          !(pack && packRules && !packRules.starPlayersAllowed) &&
          (!advancedMode ? (
            <p
              data-testid="star-players-requires-advanced"
              className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-2"
            >
              ⭐ Le recrutement de Star Players est réservé à l&apos;Édition
              avancée — activez « Édition avancée » pour y accéder.
            </p>
          ) : starsNeedMorePlayers !== null ? (
            // Le règlement exige un effectif régulier minimum avant tout
            // Star Player : proposer la liste reviendrait à faire refuser le
            // build par le serveur.
            <p
              data-testid="star-players-requires-roster-size"
              className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2"
            >
              ⭐ {pack?.shortLabel} : recrute d&apos;abord{" "}
              {starsNeedMorePlayers} joueurs réguliers ({totalPlayers}{" "}
              sélectionné{totalPlayers > 1 ? "s" : ""}) avant de faire appel à
              un Star Player.
            </p>
          ) : regionalLeagueMissing ? (
            // Les recrues dépendent de la Ligue : tant qu'elle n'est pas
            // tranchée, proposer une liste reviendrait à proposer l'union des
            // Ligues du roster, donc des Star Players que la création refuse.
            <p
              data-testid="star-players-requires-league"
              className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2"
            >
              ⭐ Choisis d&apos;abord ta Ligue régionale : c&apos;est elle qui
              détermine les Star Players recrutables.
            </p>
          ) : (
            <StarPlayerSelector
              roster={rosterId}
              ruleset={ruleset}
              regionalLeague={regionalLeague}
              selectedStarPlayers={selectedStarPlayers}
              onSelectionChange={setSelectedStarPlayers}
              currentPlayerCount={totalPlayers}
              availableBudget={Math.max(0, budgetBeforeStars * 1000)}
              excludedSlugs={pack?.bannedStarPlayers}
              onSelectedCostChange={setSelectedStarCost}
              maxTotalPlayers={constraints.maxPlayers}
            />
          ))}
        {discardedInducements.length > 0 && (
          <p
            data-testid="clone-discarded-inducements"
            className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2"
          >
            🎁 Coups de pouce de l&apos;équipe de base non repris (la coupe ne
            les vend pas à la création) :{" "}
            {discardedInducements
              .map((d) => `${d.name} ×${d.quantity}`)
              .join(", ")}
            .
          </p>
        )}
        {inducementsAllowed && (
          <BuildInducementPicker
            options={inducementOptions}
            selection={inducementSelection}
            onChange={setInducementSelection}
            loading={inducementsLoading}
            // Ce qui reste une fois joueurs, staff et Star Players payés.
            availableBudgetK={budgetBeforeStars - starPlayersCost + inducementsCost}
            hint={
              pack
                ? `${pack.shortLabel} : l'or non dépensé à la création est perdu, et les coups de pouce ne s'achètent qu'ici.`
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
}

interface SummaryMetricProps {
  label: string;
  value: string;
  tone: "success" | "danger" | "neutral";
  testId?: string;
  className?: string;
}

function SummaryMetric({
  label,
  value,
  tone,
  testId,
  className,
}: SummaryMetricProps) {
  const toneClasses =
    tone === "danger"
      ? "text-red-600"
      : tone === "success"
        ? "text-emerald-700"
        : "text-gray-900";
  return (
    <div className={`flex flex-col min-w-0 ${className ?? ""}`}>
      <span className="text-[10px] md:text-xs uppercase tracking-wide text-gray-500 leading-none">
        {label}
      </span>
      <span
        data-testid={testId}
        className={`text-base md:text-lg font-bold tabular-nums leading-tight ${toneClasses}`}
      >
        {value}
      </span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | null }) {
  // AG/PA/AV suffixées d'un "+" (notation BB) via le formateur partagé.
  return (
    <span className="text-gray-700">
      <span className="text-gray-500">{label}</span>
      <span className="ml-1 font-medium tabular-nums">
        {formatStatByLabel(label, value)}
      </span>
    </span>
  );
}

