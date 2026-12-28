"use client";
import { getDisplayName, type ExtendedGameState } from "@bb/game-engine";

export function ReserveStrip({
  state,
  myTeamSide,
  selectedFromReserve,
  setSelectedFromReserve,
  setupSubmitting,
  onReplace,
}: {
  state: ExtendedGameState;
  myTeamSide: "A" | "B" | null;
  selectedFromReserve: string | null;
  setSelectedFromReserve: (id: string | null) => void;
  setupSubmitting: boolean;
  onReplace?: (incoming: string, outgoing: string) => void;
}) {
  const starters = state.players.filter(
    (p) => p.team === myTeamSide && p.pos.x >= 0 && (!p.state || p.state === "active"),
  );
  const reserve = state.players.find(
    (p) => p.id === selectedFromReserve && p.team === myTeamSide &&
      p.pos.x < 0 && (!p.state || p.state === "active"),
  );
  const full = starters.length === 11 && !!onReplace;
  return (
    <>
      {" "}
      {state.preMatch?.phase === "setup" &&
        myTeamSide === state.preMatch.currentCoach && (
          <section
            aria-label="Réserves"
            className="sticky top-0 z-30 rounded-xl bg-slate-900 px-3 py-2 text-white shadow-lg"
          >
            <p className="text-sm font-bold text-amber-300" aria-live="polite">
              {full && reserve ? "Choisis le titulaire à remplacer par " + reserve.name : selectedFromReserve
                ? `${state.players.find((p) => p.id === selectedFromReserve)?.name} · Touchez une case éclairée`
                : state.players.some(
                      (p) =>
                        p.team === myTeamSide &&
                        p.pos.x < 0 &&
                        (!p.state || p.state === "active"),
                    )
                  ? full ? "Onze placés · Choisis un remplaçant ou valide avec Prêt !" : "Banc · Touchez un joueur puis une case"
                  : "Effectif placé · Validez avec Prêt !"}
            </p>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {state.players
                .filter(
                  (p) =>
                    p.team === myTeamSide &&
                    p.pos.x < 0 &&
                    (!p.state || p.state === "active"),
                )
                .map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    disabled={setupSubmitting}
                    aria-pressed={selectedFromReserve === p.id}
                    className={`shrink-0 rounded-lg border px-3 py-2 text-left text-sm ${selectedFromReserve === p.id ? "border-amber-300 bg-amber-300 text-slate-950" : "border-slate-600 bg-slate-800"}`}
                    onClick={() =>
                      setSelectedFromReserve(
                        selectedFromReserve === p.id ? null : p.id,
                      )
                    }
                  >
                    <strong>
                      #{p.number} {p.name}
                    </strong>
                    <span className="block text-xs">{getDisplayName(p.position, state.ruleset)}</span>
                  </button>
                ))}
            </div>
            {full && reserve && (
              <div role="group" aria-label="Titulaire à remplacer"
                className="flex gap-2 overflow-x-auto py-1">
                {starters.map((p) => (
                  <button type="button" key={p.id} disabled={setupSubmitting || p.isCaptain === true}
                    className="min-h-11 shrink-0 rounded-lg border border-amber-300 px-3 text-sm"
                    onClick={() => onReplace?.(reserve.id, p.id)}>
                    {p.isCaptain ? "Capitaine obligatoire" : "Sortir"} #{p.number} {p.name}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
    </>
  );
}
