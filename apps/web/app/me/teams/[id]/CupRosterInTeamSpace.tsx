"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "../../../lib/api-client";
import TeamRosterPanel, { formatGold, type RosterPlayer, type RosterTeam } from "../../../components/TeamRosterPanel";
import { useLanguage } from "../../../contexts/LanguageContext";

interface CupRosterView {
  source: "registration" | "live";
  cup: { id: string; name: string };
  team: RosterTeam;
  players: RosterPlayer[];
  inducements?: Array<{ name: string; quantity: number; unitCost: number }>;
}

/** Même lecture que la fiche de coupe : ne réécrit jamais le roster général. */
export default function CupRosterInTeamSpace({ cupId, teamId }: { cupId: string; teamId: string }) {
  const { language } = useLanguage();
  const en = language === "en";
  const [data, setData] = useState<CupRosterView | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(false);
    apiRequest<CupRosterView>(`/cup/${encodeURIComponent(cupId)}/teams/${encodeURIComponent(teamId)}/roster-view`)
      .then((view) => {
        if (cancelled) return;
        if (view?.cup?.id !== cupId || view?.team?.id !== teamId || !Array.isArray(view.players)) {
          setError(true);
          return;
        }
        setData(view);
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [cupId, teamId]);

  return (
    <section data-testid="team-cup-roster" className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 sm:p-4">
      <h2 className="text-lg font-semibold">
        {en ? "Cup roster" : "Roster de la coupe"}
        {data ? ` — ${data.cup.name}` : ""}
      </h2>
      {error ? (
        <p role="alert">{en ? "Could not load the cup roster." : "Impossible de charger le roster de la coupe."}</p>
      ) : !data ? (
        <p role="status">{en ? "Loading cup roster…" : "Chargement du roster de la coupe…"}</p>
      ) : (
        <TeamRosterPanel
          testId="team-cup-roster-panel"
          competition="cup"
          team={data.team}
          players={data.players}
          notice={<p className="text-sm text-indigo-800">
            {data.source === "registration"
              ? en ? "Registered roster, including commissioner corrections. Separate from the base team." : "Roster d'inscription, corrections du commissaire incluses. Distinct du roster général de l'équipe."
              : en ? "Historical entry without a registered roster." : "Inscription historique sans roster figé."}
          </p>}
        >
          {!!data.inducements?.length && (
            <ul className="flex flex-wrap gap-2 text-sm" aria-label={en ? "Build inducements" : "Coups de pouce de création"}>
              {data.inducements.map((i) => (
                <li key={i.name} className="rounded bg-white px-2 py-1">{i.name} ×{i.quantity} ({formatGold(i.unitCost * i.quantity)})</li>
              ))}
            </ul>
          )}
        </TeamRosterPanel>
      )}
    </section>
  );
}
