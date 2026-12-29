import { BlockForecast } from "./BlockForecast";
import { routeSummary } from "../utils/route-summary";
import type { useMovementPlanner } from "../hooks/useMovementPlanner";

export function RouteControls({
  plan,
}: {
  plan: ReturnType<typeof useMovementPlanner>;
}) {
  const { route, busy, error } = plan;
  if (!plan.enabled && !busy && !error) return null;
  const summary = route && routeSummary(route);
  const button =
    "min-h-11 touch-manipulation rounded-lg border border-slate-500 px-2 py-2 text-sm aria-pressed:bg-amber-400 aria-pressed:text-slate-950";
  return (
    <section
      aria-label="Trajet"
      data-testid="route-planner"
      className="relative [@media(min-height:700px)]:sticky top-1 z-20 mx-auto mb-2 max-w-xl rounded-xl bg-slate-950 p-2 text-white shadow-lg"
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
            {plan.forecast && <BlockForecast info={plan.forecast} ruleset={plan.ruleset}/> }
            {plan.frenzyHint && (
              <p className="text-center text-sm text-amber-200">{plan.frenzyHint}</p>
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
                {summary.tests.length ? (
                  <details className="my-1 rounded bg-slate-800">
                    <summary className="cursor-pointer py-2 text-amber-200">
                      {summary.tests.length}{" "}
                      {summary.tests.length === 1 ? "jet" : "jets"} ·{" "}
                      {summary.tests[0].label} au pas {summary.tests[0].step}
                    </summary>
                    <ol className="max-h-24 overflow-y-auto px-3 pb-2 text-left">
                      {summary.tests.map((test, i) => (
                        <li
                          className="flex items-center justify-between gap-2"
                          key={i}
                        >
                          <span>
                            Pas {test.step} · case {test.square}
                          </span>
                          <strong>{test.label}</strong>
                        </li>
                      ))}
                    </ol>
                  </details>
                ) : (
                  <p>Aucun jet de déplacement prévu</p>
                )}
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
                    {plan.recovered ? "Reprendre le trajet" : "Confirmer le trajet"}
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
