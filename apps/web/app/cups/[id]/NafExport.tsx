"use client";
import { useState } from "react";
import { useDisplayLanguage } from "../../contexts/LanguageContext";
import { downloadCoachFile } from "../../lib/coach-files";
import { nafGames, nafXml } from "./naf-results";
import type { CupRoundView } from "./CupRoundsView";

export default function NafExport({ rounds }: { rounds: CupRoundView[] }) {
  const en = useDisplayLanguage() === "en";
  const [failed, setFailed] = useState(false);
  let games: ReturnType<typeof nafGames>;
  try {
    games = nafGames(rounds);
  } catch {
    return (
      <span className="text-sm">
        {en
          ? "NAF export requires completed rounds and validated results."
          : "Export NAF en attente des rondes terminées et des résultats validés."}
      </span>
    );
  }
  if (!games.length) return null;
  const teams = new Map(
    games.flatMap((g) => [g.home, g.away]).map((t) => [t.id, t]),
  );
  return (
    <details className="max-w-full rounded-lg border bg-white p-3 text-sm text-gray-900">
      <summary className="cursor-pointer font-semibold">
        Export NAF XML · {en ? "Beta" : "Bêta"} ({games.length})
      </summary>
      <p className="my-3 max-w-lg">
        {en
          ? "Registered coaches only. Check NAF names, races and local start times. Byes excluded. Test the file with the NAF before submission."
          : "Coachs inscrits uniquement. Vérifie les noms NAF, races et heures locales. Exemptions exclues. Teste le fichier auprès de la NAF avant envoi."}
      </p>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          try {
            const xml = nafXml(games, (key) => String(values.get(key) ?? ""));
            downloadCoachFile(
              new File([xml], "naf.xml", { type: "application/xml" }),
            );
            setFailed(false);
          } catch {
            setFailed(true);
          }
        }}
      >
        {Array.from(new Set(games.map((g) => g.round)), (n) => (
          <label key={n} className="block">
            {en ? "Round" : "Ronde"} {n}{" "}
            <input
              required
              className="rounded border p-2"
              type="datetime-local"
              name={"round-" + n}
            />
          </label>
        ))}
        {Array.from(teams.values(), (team) => (
          <fieldset key={team.id} className="grid gap-2 sm:grid-cols-3">
            <legend>
              {team.name} · {team.roster}
            </legend>
            <label>
              {en ? "NAF name" : "Nom NAF"}
              <input
                required
                className="block w-full rounded border p-2"
                name={"name-" + team.id}
                defaultValue={team.coachName ?? ""}
              />
            </label>
            <label>
              N° NAF
              <input
                required
                className="block w-full rounded border p-2"
                inputMode="numeric"
                pattern="[1-9][0-9]*"
                name={"number-" + team.id}
              />
            </label>
            <label>
              Race (EN)
              <input
                required
                className="block w-full rounded border p-2"
                name={"race-" + team.id}
              />
            </label>
          </fieldset>
        ))}
        {failed && (
          <p role="alert">
            {en
              ? "Check unique coaches and chronological times."
              : "Vérifie les doublons de coachs et l’ordre des horaires."}
          </p>
        )}
        <button
          type="submit"
          className="min-h-11 rounded bg-emerald-700 px-4 text-white"
        >
          {en ? "Download XML" : "Télécharger le XML"}
        </button>
      </form>
    </details>
  );
}
