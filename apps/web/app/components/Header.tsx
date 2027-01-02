"use client";
import { useState, useRef, useEffect } from "react";
import { useMobileInstall } from "./MobileInstall";
import Logo from "./Logo";
import AuthBar from "../AuthBar";
import LanguageSwitcher from "./LanguageSwitcher";
import NotificationsBell from "./NotificationsBell";
import { useLanguage } from "../contexts/LanguageContext";
import { useFeatureFlag } from "../hooks/useFeatureFlag";
import {
  ONLINE_PLAY_FLAG,
  NUFFLE_COACH_FLAG,
  FRIENDLY_FLAG,
  OFFLINE_MATCH_FLAG,
} from "../lib/featureFlagKeys";

type DropdownId =
  | "competitions"
  | "compendium"
  | "tools"
  | "play"
  | "nuffle-coach"
  | null;

/**
 * Outils d'analyse du catalogue. Ils vivaient uniquement au fond de
 * `/teams` — ce menu dedie (et son pendant mobile) est leur point d'entree.
 */
const TOOL_LINKS: ReadonlyArray<{
  href: string;
  icon: string;
  labelKey: "compareTeams" | "positionsStudy" | "comparePositions" | "tierList";
}> = [
  { href: "/teams/comparer", icon: "⚔️", labelKey: "compareTeams" },
  { href: "/teams/positions", icon: "📊", labelKey: "positionsStudy" },
  { href: "/teams/positions/comparer", icon: "🔬", labelKey: "comparePositions" },
  { href: "/teams/tier-list", icon: "🏅", labelKey: "tierList" },
];

export default function Header() {
  const { t, language } = useLanguage();
  const en = language === "en";
  const labels = {
    myLeagues: en ? "My leagues" : "Mes championnats",
    newLeague: en ? "Create a league" : "Créer un championnat",
    publicLeagues: en ? "Public leagues" : "Championnats publics",
    joinCode: en ? "Join with a code" : "Rejoindre via code",
    players: en ? "Player catalogue" : "Catalogue joueurs",
    about: en ? "About" : "À propos",
    search: en ? "Search" : "Rechercher",
    gameHelp: en ? "Game reference" : "Aide de jeu",
    leagues: en ? "Leagues" : "Ligues",
    siteHelp: en ? "Site help" : "Aide du site",
  };
  const install = useMobileInstall(en);
  const onlinePlayEnabled = useFeatureFlag(ONLINE_PLAY_FLAG);
  const nuffleCoachEnabled = useFeatureFlag(NUFFLE_COACH_FLAG);
  // Partie offline : OFF par défaut, la saisie passe par la feuille de match.
  const friendly = useFeatureFlag(FRIENDLY_FLAG);
  const offlineMatchEnabled = useFeatureFlag(OFFLINE_MATCH_FLAG);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<DropdownId>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMobileMenuOpen(false);
      }
      const clickedInsideAnyDropdown = Object.values(dropdownRefs.current).some(
        (ref) => ref && ref.contains(event.target as Node)
      );
      if (!clickedInsideAnyDropdown) {
        setOpenDropdown(null);
      }
    }

    function handleResize() {
      if (window.innerWidth >= 1024) {
        setMobileMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", handleResize);

    if (mobileMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", handleResize);
      document.body.style.overflow = "";
    };
  }, [mobileMenuOpen]);

  const toggleDropdown = (id: DropdownId) => {
    setOpenDropdown((prev) => (prev === id ? null : id));
  };

  const navLinkClass =
    "text-sm font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold hover:underline transition-colors whitespace-nowrap";

  const dropdownTriggerClass = (id: DropdownId) =>
    `flex items-center gap-1 text-sm font-subtitle font-semibold whitespace-nowrap transition-colors ${
      openDropdown === id
        ? "text-nuffle-gold"
        : "text-nuffle-bronze hover:text-nuffle-gold"
    }`;

  const dropdownItem = (href: string, icon: string, label: string) => (
    <a
      href={href}
      onClick={() => setOpenDropdown(null)}
      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 hover:text-nuffle-bronze transition-colors whitespace-nowrap"
    >
      <span>{icon}</span>
      <span>{label}</span>
    </a>
  );

  const chevron = (id: DropdownId) => (
    <svg
      className={`w-3.5 h-3.5 transition-transform ${openDropdown === id ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  );

  return (
    <div className="flex items-center justify-between mb-6 relative" ref={menuRef}>
      <div className="flex items-center gap-3 sm:gap-4 md:gap-8 min-w-0 flex-1">
        <Logo variant="compact" showText={true} />

        {/* Navigation desktop */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-6">

          {/* Jouer — dropdown quand les deux modes sont actifs ; sinon le
              seul mode actif devient un lien direct, et rien du tout si les
              deux sont coupés. */}
          {onlinePlayEnabled && offlineMatchEnabled ? (
            <div
              className="relative"
              ref={(el) => { dropdownRefs.current["play"] = el; }}
            >
              <button
                onClick={() => toggleDropdown("play")}
                className={dropdownTriggerClass("play")}
              >
                🎮 {t.nav.play}
                {chevron("play")}
              </button>
              {openDropdown === "play" && (
                <div className="absolute left-0 top-full mt-2 w-52 bg-white border border-gray-200 rounded-xl shadow-lg z-50 py-1 overflow-hidden">
                  <a
                    href="/play"
                    onClick={() => setOpenDropdown(null)}
                    className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-nuffle-gold hover:bg-yellow-50 transition-colors"
                  >
                    <span>⚔️</span>
                    <span>{t.nav.playOnline}</span>
                  </a>
                  {dropdownItem("/local-matches", "🎮", t.nav.offlineMatches)}
                </div>
              )}
            </div>
          ) : onlinePlayEnabled ? (
            <a href="/play" className={navLinkClass} data-testid="nav-play-online">
              ⚔️ {t.nav.playOnline}
            </a>
          ) : offlineMatchEnabled ? (
            <a href="/local-matches" className={navLinkClass}>
              🎮 {t.nav.offlineMatches}
            </a>
          ) : null}

          {/* Accès rapide à la gestion de mes rosters */}
          {friendly && <a className={navLinkClass} href="/friendly">🤝 Amicaux</a>}
          <a href="/me/teams" className={navLinkClass} data-testid="nav-my-teams">
            ⚽ {t.auth.myTeams}
          </a>

          {/* Compétitions */}
          <div
            className="relative"
            ref={(el) => { dropdownRefs.current["competitions"] = el; }}
          >
            <button
              onClick={() => toggleDropdown("competitions")}
              className={dropdownTriggerClass("competitions")}
            >
              🏆 {t.nav.competitions}
              {chevron("competitions")}
            </button>
            {openDropdown === "competitions" && (
              <div className="absolute left-0 top-full mt-2 w-48 bg-white border border-gray-200 rounded-xl shadow-lg z-50 py-1 overflow-hidden">
                {dropdownItem("/leagues", "🏅", t.nav.leagues)}
                {dropdownItem("/cups", "🏆", t.nav.cups)}
                {onlinePlayEnabled && dropdownItem("/leaderboard", "📊", t.nav.leaderboard)}
              </div>
            )}
          </div>

          {/* Nuffle Coach (fantasy NFL) — gate par flag */}
          {nuffleCoachEnabled && (
            <div
              className="relative"
              ref={(el) => { dropdownRefs.current["nuffle-coach"] = el; }}
            >
              <button
                onClick={() => toggleDropdown("nuffle-coach")}
                className={dropdownTriggerClass("nuffle-coach")}
              >
                🏈 Nuffle Coach
                {chevron("nuffle-coach")}
              </button>
              {openDropdown === "nuffle-coach" && (
                <div className="absolute left-0 top-full mt-2 w-56 bg-white border border-gray-200 rounded-xl shadow-lg z-50 py-1 overflow-hidden">
                  {dropdownItem("/nfl-fantasy", "🏟️", labels.myLeagues)}
                  {dropdownItem("/nfl-fantasy/new", "➕", labels.newLeague)}
                  {dropdownItem("/nfl-fantasy/public", "🌐", labels.publicLeagues)}
                  {dropdownItem("/nfl-fantasy/join", "🤝", labels.joinCode)}
                  {dropdownItem("/nfl-fantasy/players", "📋", labels.players)}
                  {dropdownItem("/nfl-fantasy/about", "ℹ️", labels.about)}
                </div>
              )}
            </div>
          )}

          {/* Compendium */}
          <div
            className="relative"
            ref={(el) => { dropdownRefs.current["compendium"] = el; }}
          >
            <button
              onClick={() => toggleDropdown("compendium")}
              className={dropdownTriggerClass("compendium")}
            >
              📖 {t.nav.compendium}
              {chevron("compendium")}
            </button>
            {openDropdown === "compendium" && (
              <div className="absolute left-0 top-full mt-2 w-48 bg-white border border-gray-200 rounded-xl shadow-lg z-50 py-1 overflow-hidden">
                {dropdownItem("/recherche", "🔍", labels.search)}
                {dropdownItem("/aide-de-jeu", "🎲", labels.gameHelp)}
                {dropdownItem("/compendium", "📜", t.nav.rules)}
                {dropdownItem("/teams", "⚽", t.nav.teams)}
                {dropdownItem("/ligues", "🏆", labels.leagues)}
                {dropdownItem("/skills", "📚", t.nav.skills)}
                {dropdownItem("/star-players", "⭐", t.nav.starPlayers)}
                <div className="my-1 border-t border-gray-100" />
                {dropdownItem("/aide", "❓", labels.siteHelp)}
              </div>
            )}
          </div>

          {/* Outils d'analyse (comparateurs, etudes, tier list) */}
          <div
            className="relative"
            ref={(el) => { dropdownRefs.current["tools"] = el; }}
          >
            <button
              onClick={() => toggleDropdown("tools")}
              className={dropdownTriggerClass("tools")}
              data-testid="nav-tools"
            >
              🧰 {t.nav.tools}
              {chevron("tools")}
            </button>
            {openDropdown === "tools" && (
              <div className="absolute left-0 top-full mt-2 w-60 bg-white border border-gray-200 rounded-xl shadow-lg z-50 py-1 overflow-hidden">
                {TOOL_LINKS.map((tool) =>
                  dropdownItem(tool.href, tool.icon, t.nav[tool.labelKey]),
                )}
              </div>
            )}
          </div>

          {/* Blog */}
          <a href="/blog" className={navLinkClass}>
            📝 {t.nav.blog}
          </a>

          {/* Soutenir */}
          <a
            href="/support"
            className="text-sm font-subtitle font-semibold text-nuffle-red hover:text-nuffle-gold hover:underline transition-colors whitespace-nowrap inline-flex items-center gap-1"
            title={t.support?.navLabel || "Soutenir"}
          >
            <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            </svg>
            {t.support?.navLabel || "Soutenir"}
          </a>
        </nav>
      </div>

      {/* Actions desktop */}
      <div className="hidden lg:flex items-center gap-2 xl:gap-3 flex-shrink-0">
        <LanguageSwitcher />
        {/* Cloche + compteur de non lus (coach connecté uniquement). */}
        <NotificationsBell />
        <AuthBar />
      </div>

      {/* Cloche mobile/tablet : accessible sans ouvrir le menu. */}
      <NotificationsBell variant="mobile" />

      {/* Bouton hamburger mobile/tablet */}
      <button
        onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
        className="lg:hidden p-2 rounded-lg hover:bg-gray-100 active:bg-gray-200 transition-colors flex-shrink-0"
        aria-label="Menu"
        aria-expanded={mobileMenuOpen}
      >
        <svg
          className="w-6 h-6 text-nuffle-anthracite"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          {mobileMenuOpen ? (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          ) : (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          )}
        </svg>
      </button>

      {/* Menu mobile/tablet */}
      {mobileMenuOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/50 z-40 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="fixed top-0 right-0 h-full supports-[height:100dvh]:h-[100dvh] overscroll-contain pb-[env(safe-area-inset-bottom)] w-80 max-w-[85vw] sm:max-w-sm bg-white shadow-2xl z-50 lg:hidden overflow-y-auto">
            <div className="p-4 sm:p-6 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <Logo variant="compact" showText={true} />
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg hover:bg-gray-100 active:bg-gray-200 transition-colors"
                aria-label={en ? "Close menu" : "Fermer le menu"}
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Jouer */}
            <nav className="p-4 sm:p-6 space-y-1 border-b border-gray-200">
              <p className="px-2 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                {t.nav.play}
              </p>
              {onlinePlayEnabled && (
                <a
                  href="/play"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-gold hover:text-nuffle-bronze transition-colors"
                >
                  ⚔️ {t.nav.playOnline}
                </a>
              )}
              {friendly && <a className="block min-h-11 p-2 font-semibold" href="/friendly" onClick={() => setMobileMenuOpen(false)}>🤝 Matchs amicaux</a>}
              {offlineMatchEnabled && (
                <a
                  href="/local-matches"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  🎮 {t.nav.offlineMatches}
                </a>
              )}
              {/* Accès rapide à la gestion de mes rosters */}
              <a
                href="/me/teams"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                data-testid="mobile-nav-my-teams"
              >
                ⚽ {t.auth.myTeams}
              </a>
            </nav>

            {/* Compétitions */}
            <nav className="p-4 sm:p-6 space-y-1 border-b border-gray-200">
              <p className="px-2 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                🏆 {t.nav.competitions}
              </p>
              <a
                href="/leagues"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                🏅 {t.nav.leagues}
              </a>
              <a
                href="/cups"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                🏆 {t.nav.cups}
              </a>
              {onlinePlayEnabled && (
                <a
                  href="/leaderboard"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  📊 {t.nav.leaderboard}
                </a>
              )}
            </nav>

            {/* Nuffle Coach (mobile) — gate par flag */}
            {nuffleCoachEnabled && (
              <nav className="p-4 sm:p-6 space-y-1 border-b border-gray-200">
                <p className="px-2 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                  🏈 Nuffle Coach
                </p>
                <a
                  href="/nfl-fantasy"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  🏟️ {labels.myLeagues}
                </a>
                <a
                  href="/nfl-fantasy/new"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  ➕ {labels.newLeague}
                </a>
                <a
                  href="/nfl-fantasy/public"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  🌐 {labels.publicLeagues}
                </a>
                <a
                  href="/nfl-fantasy/join"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  🤝 {labels.joinCode}
                </a>
                <a
                  href="/nfl-fantasy/players"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  📋 {labels.players}
                </a>
                <a
                  href="/nfl-fantasy/about"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  ℹ️ {labels.about}
                </a>
              </nav>
            )}

            {/* Compendium */}
            <nav className="p-4 sm:p-6 space-y-1 border-b border-gray-200">
              <p className="px-2 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                📖 {t.nav.compendium}
              </p>
              <a
                href="/recherche"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                🔍 {labels.search}
              </a>
              <a
                href="/aide-de-jeu"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                🎲 {labels.gameHelp}
              </a>
              <a
                href="/compendium"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                📜 {t.nav.rules}
              </a>
              <a
                href="/teams"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                ⚽ {t.nav.teams}
              </a>
              <a
                href="/ligues"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                🏆 {labels.leagues}
              </a>
              <a
                href="/skills"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                📚 {t.nav.skills}
              </a>
              <a
                href="/star-players"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                ⭐ {t.nav.starPlayers}
              </a>
              <a
                href="/aide"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                data-testid="mobile-nav-help"
              >
                ❓ {labels.siteHelp}
              </a>
            </nav>

            {/* Outils d'analyse */}
            <nav className="p-4 sm:p-6 space-y-1 border-b border-gray-200">
              <p className="px-2 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                🧰 {t.nav.tools}
              </p>
              {TOOL_LINKS.map((tool) => (
                <a
                  key={tool.href}
                  href={tool.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                >
                  {tool.icon} {t.nav[tool.labelKey]}
                </a>
              ))}
              <a href="/offline-kit" className="flex items-center min-h-11 px-2 font-semibold text-nuffle-bronze" onClick={() => setMobileMenuOpen(false)}>
                {en ? "Offline kit" : "Kit hors ligne"}
              </a>
            </nav>

            {/* Blog */}
            <nav className="p-4 sm:p-6 space-y-1 border-b border-gray-200">
              <a
                href="/blog"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-2 py-2.5 text-base font-subtitle font-semibold text-nuffle-bronze hover:text-nuffle-gold transition-colors"
              >
                📝 {t.nav.blog}
              </a>
            </nav>

            {install}
            {/* Langue + Soutenir */}
            <div className="p-4 sm:p-6 space-y-4 border-b border-gray-200">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700">{en ? "Language" : "Langue"}</span>
                <LanguageSwitcher />
              </div>
              <a
                href="/support"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 text-sm font-semibold text-nuffle-red hover:text-nuffle-gold transition-colors"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>
                {t.support?.navLabel || "Soutenir"}
              </a>
            </div>

            {/* AuthBar mobile */}
            <div className="p-4 sm:p-6">
              <AuthBar isMobileMenu={true} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
