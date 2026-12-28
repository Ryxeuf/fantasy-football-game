"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PracticeStep, TrainingLink } from "./PracticeStep";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  advanceTutorialProgress,
  createTutorialProgress,
  findTutorialScript,
  getCurrentStep,
  getProgressRatio,
  getRecommendedTeamsForBeginners,
  getTutorialBadge,
  goBackTutorialProgress,
  isTutorialComplete,
  restartTutorialProgress,
  type TutorialProgress,
  type TutorialScript,
  type TutorialStep,
} from "@bb/game-engine";
import { useLanguage } from "../../contexts/LanguageContext";
import { API_BASE } from "../../auth-client";

const STORAGE_PREFIX = "nuffle.tutorial.progress.";

/**
 * S26 DoD — Telemetrie tutoriel fire-and-forget.
 *
 * Notifie le backend qu'une lecon vient d'etre terminee. Idempotent
 * cote serveur (upsert sur (userId, lessonSlug)). Toute erreur reseau
 * est silencieuse pour ne pas degrader l'experience tutoriel.
 *
 * Si l'utilisateur est invite (pas de token), on no-op : le KPI ne
 * mesure que les comptes authentifies, donc le ratio reste fiable.
 */
function reportLessonCompletion(slug: string): void {
  if (typeof window === "undefined") return;
  let token: string | null = null;
  try {
    token = window.localStorage.getItem("auth_token");
  } catch {
    return;
  }
  if (!token) return;
  const url = `${API_BASE}/tutorial/lessons/${encodeURIComponent(slug)}/complete`;
  void fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    keepalive: true,
  }).catch(() => {
    /* fire-and-forget : ne jamais casser le tutoriel sur un echec reseau. */
  });
}

function getLocalizedStepText(
  step: TutorialStep,
  key: "title" | "body" | "tip",
  lang: "fr" | "en",
): string {
  if (key === "title") return lang === "fr" ? step.titleFr : step.titleEn;
  if (key === "body") return lang === "fr" ? step.bodyFr : step.bodyEn;
  return lang === "fr" ? step.tipFr ?? "" : step.tipEn ?? "";
}

function loadStoredProgress(slug: string): TutorialProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${slug}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      "slug" in parsed &&
      (parsed as TutorialProgress).slug === slug &&
      typeof (parsed as TutorialProgress).currentStepIndex === "number"
    ) {
      const candidate = parsed as Partial<TutorialProgress> & {
        slug: string;
        currentStepIndex: number;
      };
      return {
        slug: candidate.slug,
        currentStepIndex: candidate.currentStepIndex,
        completed: candidate.completed === true,
        completedAt:
          typeof candidate.completedAt === "string" ? candidate.completedAt : null,
        updatedAt:
          typeof candidate.updatedAt === "string" ? candidate.updatedAt : undefined,
      };
    }
  } catch {
    // Corrupted payload; discard.
  }
  return null;
}

function persistProgress(progress: TutorialProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${progress.slug}`,
      JSON.stringify(progress),
    );
  } catch {
    // Storage full or unavailable — ignore.
  }
}

export default function TutorielRunnerPage() {
  const { language } = useLanguage();
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params?.slug;
  const script = useMemo<TutorialScript | undefined>(
    () => (typeof slug === "string" ? findTutorialScript(slug) : undefined),
    [slug],
  );

  const [progress, setProgress] = useState<TutorialProgress | null>(null);
  const reportedSlugsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!script) return;
    const stored = loadStoredProgress(script.slug);
    setProgress(stored ?? createTutorialProgress(script));
  }, [script]);

  useEffect(() => {
    if (progress) {
      persistProgress(progress);
    }
  }, [progress]);

  // S26 DoD — declenche la telemetrie de fin de lecon (fire-and-forget).
  // Les rejouages ne renvoient pas l'event grace au Set local. Le serveur
  // dedup aussi via upsert, donc une double-emission accidentelle reste
  // sans effet visible.
  useEffect(() => {
    if (!progress?.completed) return;
    const slug = progress.slug;
    if (reportedSlugsRef.current.has(slug)) return;
    reportedSlugsRef.current.add(slug);
    reportLessonCompletion(slug);
  }, [progress?.completed, progress?.slug]);

  const step = useMemo<TutorialStep | undefined>(() => {
    if (!script || !progress) return undefined;
    return getCurrentStep(progress, script);
  }, [progress, script]);

  const ratio = useMemo(() => {
    if (!script || !progress) return 0;
    return getProgressRatio(progress, script);
  }, [progress, script]);

  const onNext = useCallback(() => {
    if (!script || !progress) return;
    setProgress(advanceTutorialProgress(progress, script));
  }, [progress, script]);

  const onPrev = useCallback(() => {
    if (!progress) return;
    setProgress(goBackTutorialProgress(progress));
  }, [progress]);

  const onRestart = useCallback(() => {
    if (!progress) return;
    setProgress(restartTutorialProgress(progress));
  }, [progress]);

  if (!script) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold mb-4 text-nuffle-anthracite">
          {language === "fr" ? "Tutoriel introuvable" : "Tutorial not found"}
        </h1>
        <p className="text-gray-600 mb-6">
          {language === "fr"
            ? "Le tutoriel demande n'existe pas."
            : "The requested tutorial does not exist."}
        </p>
        <button
          onClick={() => router.push("/tutoriel")}
          className="px-4 py-2 bg-nuffle-gold hover:bg-nuffle-bronze text-white rounded-lg font-semibold text-sm transition-colors"
        >
          {language === "fr" ? "Retour aux tutoriels" : "Back to tutorials"}
        </button>
      </main>
    );
  }

  if (!progress || !step) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-8">
        <p className="text-gray-500">
          {language === "fr" ? "Chargement..." : "Loading..."}
        </p>
      </main>
    );
  }

  const complete = isTutorialComplete(progress);
  const title = language === "fr" ? script.titleFr : script.titleEn;
  const stepTitle = getLocalizedStepText(step, "title", language);
  const stepBody = getLocalizedStepText(step, "body", language);
  const stepTip = getLocalizedStepText(step, "tip", language);
  const badge = getTutorialBadge(script);
  const badgeLabel = language === "fr" ? badge.labelFr : badge.labelEn;
  const recommendedTeams = getRecommendedTeamsForBeginners();

  return (
    <main className="max-w-3xl mx-auto px-4 py-8">
      <nav className="text-sm mb-4">
        <Link href="/tutoriel" className="text-nuffle-bronze hover:underline">
          &larr; {language === "fr" ? "Tous les tutoriels" : "All tutorials"}
        </Link>
      </nav>

      <header className="mb-6">
        <h1 className="text-2xl font-bold text-nuffle-anthracite">{title}</h1>
        <p className="text-sm text-gray-500 mt-1">
          {language === "fr" ? "Etape" : "Step"}{" "}
          {Math.min(progress.currentStepIndex + 1, script.steps.length)} /{" "}
          {script.steps.length}
        </p>
        <div
          className="mt-3 h-2 bg-gray-200 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(ratio * 100)}
        >
          <div
            className="h-full bg-nuffle-gold transition-all"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </div>
      </header>

      <section className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-nuffle-anthracite mb-3">
          {stepTitle}
        </h2>
        <p className="text-gray-700 whitespace-pre-wrap leading-relaxed">
          {stepBody}
        </p>
        {stepTip && (
          <p className="mt-4 text-sm text-nuffle-bronze bg-amber-50 border border-amber-200 rounded-md p-3">
            💡 {stepTip}
          </p>
        )}
      </section>

      {script.slug === "mon-premier-match" && !complete && (
        <PracticeStep key={step.id} id={step.id} fr={language === "fr"} />
      )}
      {complete && (
        <>
          <TrainingLink fr={language === "fr"} />
          <section
            data-testid="tutorial-badge-card"
            className="mt-6 bg-gradient-to-br from-amber-50 to-yellow-100 border border-amber-300 rounded-lg p-6 shadow-md"
          >
            <div className="flex items-start gap-4">
              <span className="text-5xl" aria-hidden>
                {badge.emoji}
              </span>
              <div className="flex-1">
                <p className="text-xs uppercase tracking-wide text-amber-700 font-semibold">
                  {language === "fr" ? "Badge debloque" : "Badge unlocked"}
                </p>
                <h3 className="text-xl font-bold text-nuffle-anthracite mt-1">
                  {badgeLabel}
                </h3>
                <p className="mt-2 text-sm text-amber-900 font-medium">
                  +{badge.xp} XP
                </p>
                <p className="mt-3 text-sm text-gray-700">
                  {language === "fr"
                    ? "Continue ton apprentissage en explorant les autres tutoriels ou en lancant ton premier match contre l'IA."
                    : "Keep learning by exploring more tutorials or starting your first match against the AI."}
                </p>
              </div>
            </div>
          </section>

          <section
            data-testid="tutorial-recommended-teams"
            className="mt-6 bg-white border border-gray-200 rounded-lg p-6 shadow-sm"
          >
            <h3 className="text-lg font-bold text-nuffle-anthracite">
              {language === "fr"
                ? "Essaie ces 3 equipes pour ton premier match"
                : "Try these 3 teams for your first match"}
            </h3>
            <p className="mt-1 text-sm text-gray-600">
              {language === "fr"
                ? "Ces rosters sont conseilles aux nouveaux coachs : faciles a prendre en main et resistants a l'erreur."
                : "These rosters are recommended for new coaches: easy to learn and forgiving on mistakes."}
            </p>
            <ul className="mt-4 grid gap-3 md:grid-cols-3">
              {recommendedTeams.map((reco) => {
                const recoLabel =
                  language === "fr" ? reco.labelFr : reco.labelEn;
                const recoDescription =
                  language === "fr" ? reco.descriptionFr : reco.descriptionEn;
                return (
                  <li
                    key={reco.slug}
                    data-testid={`tutorial-reco-${reco.slug}`}
                    className="border border-gray-200 rounded-md p-4 hover:border-nuffle-gold transition-colors flex flex-col"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-2xl" aria-hidden>
                        {reco.emoji}
                      </span>
                      <span className="font-semibold text-nuffle-anthracite">
                        {recoLabel}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-gray-600 flex-1">
                      {recoDescription}
                    </p>
                    <Link
                      href={`/me/teams/new?roster=${reco.slug}`}
                      className="mt-3 inline-flex justify-center px-3 py-1.5 rounded-md bg-nuffle-gold hover:bg-nuffle-bronze text-white font-semibold text-xs transition-colors"
                    >
                      {language === "fr"
                        ? "Creer cette equipe"
                        : "Create this team"}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <div className="flex items-center justify-between mt-6 gap-3 flex-wrap">
        <button
          onClick={onPrev}
          disabled={progress.currentStepIndex === 0}
          className="px-4 py-2 rounded-lg border border-gray-300 text-nuffle-anthracite hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-sm"
        >
          {language === "fr" ? "Precedent" : "Previous"}
        </button>
        <button
          onClick={onRestart}
          className="px-3 py-2 rounded-lg border border-gray-300 text-nuffle-anthracite hover:bg-gray-50 text-sm"
        >
          {language === "fr" ? "Recommencer" : "Restart"}
        </button>
        {complete ? (
          <Link
            href="/tutoriel"
            className="px-4 py-2 rounded-lg bg-nuffle-gold hover:bg-nuffle-bronze text-white font-semibold text-sm"
          >
            {language === "fr" ? "Tutoriel termine" : "Tutorial complete"} ✓
          </Link>
        ) : (
          <button
            onClick={onNext}
            className="px-4 py-2 rounded-lg bg-nuffle-gold hover:bg-nuffle-bronze text-white font-semibold text-sm"
          >
            {progress.currentStepIndex === script.steps.length - 1
              ? language === "fr"
                ? "Terminer"
                : "Finish"
              : language === "fr"
              ? "Suivant"
              : "Next"}
          </button>
        )}
      </div>
    </main>
  );
}
