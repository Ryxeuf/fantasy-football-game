import { BlockForecast } from "./BlockForecast";
import { routeRisks, routeSummary } from "../utils/route-summary";
import type { useMovementPlanner } from "../hooks/useMovementPlanner";

const percent = (p: number) =>
  p.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 1 });

export function RouteControls({
  plan,
}: {
  plan: ReturnType<typeof useMovementPlanner>;
}) {
  const { route, busy, error } = plan;
  if (!plan.enabled && !busy && !error) return null;
  const retry = route && plan.rerolls(route);
  const summary = route && routeSummary(route);
  const button =
    "min-h-11 touch-manipulation rounded-lg border border-slate-500 px-2 py-2 text-sm aria-pressed:bg-amber-400 aria-pressed:text-slate-950";
  return (
    <section
      aria-label="Trajet"
      data-testid="route-planner"
      className="relative max-h-[60dvh] overflow-y-auto [@media(min-height:700px)]:sticky top-1 z-20 mx-auto mb-2 max-w-xl rounded-xl bg-slate-950 p-2 text-white shadow-lg"
    >
      {error && (
        <button onClick={plan.cancel} className="text-amber-300">
          {error} ×
        </button>
      )}
      {busy ? (
        <p role="status">Déplacement en cours…</p>
      ) : (
        plan.enabled && (
          <>
            <div className="flex flex-wrap justify-center gap-1">
              {(["safe", "short", "manual"] as const).map((m, i) => (
                <button
                  key={m}
                  className={button}
                  aria-pressed={plan.mode === m}
                  onClick={() => {
                    if (m !== plan.mode) plan.setMode(m);
                  }}
                >
                  {["Plus sûr", "Plus court", "Manuel"][i]}
                </button>
              ))}
            </div>
            {plan.blitz && (
              <p className="text-center text-sm text-amber-200">
                {plan.opponent
                  ? "Approche de " +
                    plan.opponent +
                    " · 1 PM réservé. Confirme le blocage au contact."
                  : "Blitz · Touche un adversaire distant pour préparer ton approche."}
              </p>
            )}
            {plan.forecast && (
              <BlockForecast info={plan.forecast} ruleset={plan.ruleset} />
            )}
            {plan.frenzyHint && (
              <p className="text-center text-sm text-amber-200">
                {plan.frenzyHint}
              </p>
            )}
            {!route || !summary ? (
              <p className="mt-1 text-center text-sm">
                {plan.mode === "manual"
                  ? "Trace ton trajet case par case."
                  : "Choisis ta destination sur le terrain."}
              </p>
            ) : (
              <div aria-live="polite" className="mt-2 text-center text-sm">
                <strong>
                  {route.steps.length} pas · ≈ {summary.chance} % de réussite
                </strong>
                <p className="text-xs text-slate-300">
                  Trajet seul, hors blocage, relances et réactions
                </p>
                {retry && (
                  <div className="rounded-lg bg-slate-800 p-2 text-xs">
                    <strong className="text-emerald-200">
                      {retry.hasSkillOption && (
                        <>Compétences seules {percent(retry.skills)} · </>
                      )}
                      {retry.team ? (
                        <>Avec relance d’équipe {percent(retry.all)}</>
                      ) : (
                        "Sans relance d’équipe"
                      )}
                    </strong>
                    <p>{retry.names.join(" · ")}</p>
                    <p>
                      Meilleur choix à chaque échec. Aucun dé relancé deux fois.
                    </p>
                  </div>
                )}
                {summary.tests.length ? (
                  <details className="my-1 rounded bg-slate-800">
                    <summary className="cursor-pointer py-2 text-amber-200">
                      {summary.tests.length}{" "}
                      {summary.tests.length === 1 ? "jet" : "jets"} ·{" "}
                      {summary.tests[0].label} au pas {summary.tests[0].step}
                    </summary>
                    <ol className="max-h-24 overflow-y-auto px-3 pb-2 text-left">
                      {routeRisks(route).map((test) => (
                        <li
                          key={test.step}
                          className="border-t border-slate-600 py-1"
                        >
                          <strong>
                            Pas {test.step} · case {test.square}
                          </strong>{" "}
                          · {test.rolls}
                          <div className="flex flex-wrap justify-between gap-1 text-xs">
                            <span className="text-amber-200">
                              Échec sur la case {test.risk} %
                            </span>
                            <span className="text-emerald-200">
                              Réussite cumulée {test.cumulative} %
                            </span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </details>
                ) : (
                  <p>Aucun jet de déplacement prévu</p>
                )}
                {!plan.recovered &&
                  (!plan.alternatives ? (
                    <button className={button} onClick={plan.compare}>
                      Comparer les trajets
                    </button>
                  ) : plan.alternatives.length === 1 ? (
                    <p className="text-xs text-emerald-200">
                      Même trajet pour les deux modes.
                    </p>
                  ) : (
                    <div
                      className="mt-1 grid grid-cols-2 gap-1"
                      role="group"
                      aria-label="Comparer les trajets"
                    >
                      {plan.alternatives.map(({ path, label }) => {
                        const stats = routeSummary(path);
                        const odds = plan.rerolls(path);
                        return (
                          <button
                            key={label}
                            className={button}
                            aria-pressed={path === route}
                            onClick={() => plan.preview(path)}
                          >
                            <strong>{label}</strong>
                            <span className="block text-xs">
                              {path.steps.length} pas · {stats.tests.length} jet
                              {stats.tests.length === 1 ? "" : "s"} ·{" "}
                              {stats.chance} %
                              {odds && (
                                <span className="block">
                                  Avec relances {percent(odds.all)}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                <div className="mt-2 grid grid-cols-2 gap-1 sm:flex sm:justify-center">
                  <button className={button} onClick={plan.undo}>
                    Retirer un pas
                  </button>
                  <button className={button} onClick={plan.cancel}>
                    Annuler
                  </button>
                  <button
                    className="col-span-2 min-h-11 touch-manipulation rounded-lg bg-emerald-400 px-2 py-2 font-bold text-slate-950"
                    onClick={plan.confirm}
                  >
                    {plan.recovered
                      ? "Reprendre le trajet"
                      : "Confirmer le trajet"}
                  </button>
                </div>
              </div>
            )}
          </>
        )
      )}
    </section>
  );
}
