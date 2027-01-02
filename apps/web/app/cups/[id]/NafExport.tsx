"use client";
import { nafCoachPageUrl } from "../../me/profile/naf-number";
import { nafNumberPattern } from "./naf-results";
import { useState } from "react";
import { useDisplayLanguage } from "../../contexts/LanguageContext";
import { downloadCoachFile } from "../../lib/coach-files";
import { reviewRounds, reviewFields, nafXml } from "./naf-results";
import type { CupRoundView } from "./CupRoundsView";

export default function NafExport({ rounds }: { rounds: CupRoundView[] }) {
  const en = useDisplayLanguage() === "en";
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [issues, setIssues] = useState<string[]>([]);
  const { games, excluded, errors } = reviewRounds(rounds, en);
  if (!rounds.length) return null;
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
          ? "Registered coaches only. Check NAF names, races and local start times. Byes, cancellations and forfeits excluded. Test the file with the NAF before submission."
          : "Coachs inscrits uniquement. Vérifie les noms NAF, races et heures locales. Exemptions, annulations et forfaits exclus. Teste le fichier auprès de la NAF avant envoi."}
      </p>
      <ul className="my-2">
        {games.map((g) => (
          <li key={g.round + "-" + g.home.id}>
            {en ? "Round" : "Ronde"} {g.round} · {g.home.name} {g.score.home} –{" "}
            {g.score.away} {g.away.name}
          </li>
        ))}
      </ul>
      {excluded.length > 0 && (
        <div>
          {en ? "Excluded" : "Exclusions"} ({excluded.length})
          <ul>
            {excluded.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <ul role="alert" className="text-red-700">
          {errors.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
      )}
      <a
        className="underline"
        target="_blank"
        rel="noopener noreferrer"
        href="https://www.thenaf.net/xmlcheck.php"
      >
        {en ? "NAF validator" : "Validateur NAF"}
      </a>
      {!errors.length && games.length > 0 && (
        <form
          noValidate
          onChange={() => setIssues([])}
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            try {
              const field = (key: string) => String(values.get(key) ?? "");
              const warnings = reviewFields(games, field, en);
              setIssues(warnings);
              if (warnings.length) return;
              const xml = nafXml(games, field);
              downloadCoachFile(
                new File([xml], "naf.xml", { type: "application/xml" }),
              );
            } catch {
              setIssues([
                en ? "XML download failed." : "Échec du téléchargement XML.",
              ]);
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
                  onChange={(e) => {
                    const n = e.target.value.trim();
                    setNumbers((prev) => ({ ...prev, [team.id]: n }));
                  }}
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
              {nafNumberPattern.test(numbers[team.id] ?? "") && (
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                  href={nafCoachPageUrl(Number(numbers[team.id]))}
                >
                  {en
                    ? "Check coach in NAF directory"
                    : "Vérifier le coach dans l’annuaire NAF"}
                </a>
              )}
            </fieldset>
          ))}
          {issues.length > 0 && (
            <ul role="alert" className="text-red-700">
              {issues.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ul>
          )}
          <button
            type="submit"
            className="min-h-11 rounded bg-emerald-700 px-4 text-white"
          >
            {en ? "Download XML" : "Télécharger le XML"}
          </button>
        </form>
      )}
    </details>
  );
}
