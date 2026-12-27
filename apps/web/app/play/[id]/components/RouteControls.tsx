import type { useMovementPlanner } from "../hooks/useMovementPlanner";

export function RouteControls({
  plan,
}: {
  plan: ReturnType<typeof useMovementPlanner>;
}) {
  const { route, busy, error } = plan;
  if (!plan.enabled && !busy && !error) return null;
  const button =
    "rounded-lg border border-slate-500 px-3 py-2 text-sm aria-pressed:bg-amber-400 aria-pressed:text-slate-950";
  return (
    <section
      aria-label="Trajet"
      data-testid="route-planner"
      className="sticky top-1 z-20 mx-auto mb-2 max-w-xl rounded-xl bg-slate-950 p-2 text-white shadow-lg"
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
                  onClick={() => plan.setMode(m)}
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
            {!route ? (
              <p className="mt-1 text-center text-sm">
                {plan.mode === "manual"
                  ? "Trace ton trajet case par case."
                  : "Choisis ta destination sur le terrain."}
              </p>
            ) : (
              <div aria-live="polite" className="mt-2 text-center text-sm">
                <strong>
                  {route.steps.length} pas · ≈ {Math.round(route.chance * 100)}{" "}
                  % de réussite
                </strong>
                <p className="text-xs text-slate-300">
                  Estimation sans relances ni réactions
                </p>
                <p>
                  {route.steps
                    .flatMap((s, i) =>
                      s.rolls.map(
                        (r) =>
                          "#" + (i + 1) + " " + r.kind + " " + r.target + "+",
                      ),
                    )
                    .join(" · ") || "Aucun jet prévu"}
                </p>
                <div className="mt-2 flex flex-wrap justify-center gap-1">
                  <button className={button} onClick={plan.undo}>
                    Retirer un pas
                  </button>
                  <button className={button} onClick={plan.cancel}>
                    Annuler
                  </button>
                  <button
                    className="rounded-lg bg-emerald-400 px-3 py-2 font-bold text-slate-950"
                    onClick={plan.confirm}
                  >
                    Confirmer le trajet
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
