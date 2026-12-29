export interface CoachCareerStatsData {
  matchesPlayed:number; wins:number; draws:number; losses:number; touchdowns:number; casualties:number;
  rostersPlayed:number; onlineMatches:number; leagueMatches:number; cupMatches:number; winRate:number|null;
}
export default function CoachCareerStats({stats}:{stats:CoachCareerStatsData|null}) {
  const format=(n:number)=>n.toLocaleString("fr-FR");
  return <section className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm" aria-label="Statistiques de carrière">
    <h2 className="text-lg font-bold text-nuffle-anthracite">Statistiques de carrière</h2>
    {!stats?<p className="text-sm text-gray-500 mt-2">Statistiques momentanément indisponibles.</p>:<>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        {[
          ["Matchs joués",format(stats.matchesPlayed)],["Taux de victoire",stats.winRate==null?"—":format(stats.winRate)+" %"],
          ["Touchdowns",format(stats.touchdowns)],["Sorties infligées",format(stats.casualties)],
          ["Races jouées",format(stats.rostersPlayed)],["Ligue",format(stats.leagueMatches)],
          ["Coupe",format(stats.cupMatches)],["En ligne",format(stats.onlineMatches)],
        ].map(([label,value])=><div key={label} className="rounded-lg border border-gray-200 bg-gray-50 p-3"><p className="text-xs text-gray-600">{label}</p><p className="text-xl font-bold text-nuffle-anthracite tabular-nums">{value}</p></div>)}
      </div>
      {stats.matchesPlayed>0?<div className="mt-5">
        <div aria-hidden className="h-3 rounded-full flex overflow-hidden bg-gray-100">
          {[[stats.wins,"bg-green-600"],[stats.draws,"bg-gray-400"],[stats.losses,"bg-red-600"]].map(([n,color])=><span key={String(color)} className={String(color)} style={{width:Number(n)*100/stats.matchesPlayed+"%"}}/>)}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center mt-3">
          {([["Victoires",stats.wins,"text-green-700"],["Nuls",stats.draws,"text-gray-600"],["Défaites",stats.losses,"text-red-700"]] as const).map(([label,n,color])=><div key={label}><dt className="text-xs text-gray-600">{label}</dt><dd className={"font-semibold "+color}>{format(n)}</dd></div>)}
        </dl>
      </div>:<p className="mt-4 text-sm text-gray-600">Aucun match éligible terminé pour le moment.</p>}
      <p className="mt-3 text-xs text-gray-500">Matchs joués en ligne et résultats validés de ligue ou de coupe. Hors entraînement IA en ligne, forfaits et matchs sans résultat exploitable.</p>
    </>}
  </section>;
}
