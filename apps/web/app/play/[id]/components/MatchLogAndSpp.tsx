"use client";

/**
 * Section affichee sous le board pendant et apres le match :
 *  - `GameLog` : journal des actions (toujours visible si non vide)
 *  - `PostMatchSPP` : visible quand le match est termine, affiche
 *    les SPP par joueur avec match stats / result.
 *
 * Extrait de `play/[id]/page.tsx` dans le cadre du refactor S26.0w.
 */

import { type ExtendedGameState } from "@bb/game-engine";
import { GameLog } from "@bb/ui";
import PostMatchSPP from "../../../components/PostMatchSPP";

interface MatchLogAndSppProps {
  state: ExtendedGameState;
  rolls?: import("./RollTheatre").Step[];
  logTimes?: { id: string; timestamp: number }[];
  teamNameA: string | null | undefined;
  teamNameB: string | null | undefined;
}

export function MatchLogAndSpp({
  state,
  rolls = [],
  logTimes = [],
  teamNameA,
  teamNameB,
}: MatchLogAndSppProps) {
  return (
    <>
      {rolls.some(step => step.dice.length) && (
        <details className="mx-auto my-2 max-w-5xl rounded-lg bg-white p-3 text-slate-900">
          <summary className="cursor-pointer font-bold">Journal des dés · détail des jets</summary>
          <ol className="max-h-80 overflow-y-auto divide-y">
            {rolls.filter(step => step.dice.length).reverse().map(step => (
              <li key={step.id} className="py-2 text-sm">
                <strong>{step.title}</strong> · {step.actor}
                {step.timestamp && <span> · {new Date(step.timestamp).toLocaleTimeString("fr-FR")}</span>}
                <div>{step.dice.map(d => "D" + d.sides + " = " + d.value).join(" · ")} → {step.result}</div>
              </li>
            ))}
          </ol>
        </details>
      )}
      {state.gameLog && state.gameLog.length > 0 && (
        <div className="mt-2 w-full max-w-5xl mx-auto">
          <GameLog logEntries={state.gameLog.map((entry, index, entries) => {
            // Socket updates may contain only the tail of the full journal.
            const time = logTimes[logTimes.length - entries.length + index];
            return !entry.timestamp && time?.id === entry.id
              ? { ...entry, timestamp: time.timestamp }
              : entry;
          })} />
        </div>
      )}

      {state.gamePhase === "ended" &&
        state.matchStats &&
        Object.keys(state.matchStats).length > 0 &&
        state.matchResult &&
        state.players && (
          <div className="mt-6">
            <PostMatchSPP
              matchStats={state.matchStats}
              matchResult={state.matchResult}
              players={state.players.map((p) => ({
                id: p.id,
                team: p.team,
                name: p.name,
                number: p.number ?? 0,
                position: p.position ?? "",
              }))}
              teamAName={teamNameA || state.teamNames?.teamA || "Équipe A"}
              teamBName={teamNameB || state.teamNames?.teamB || "Équipe B"}
            />
          </div>
        )}
    </>
  );
}
