"use client";

import { useState } from "react";

const METRICS = {
  matchesPlayed: "Matchs joués", wins: "Victoires", draws: "Matchs nuls", losses: "Défaites",
  touchdowns: "Touchdowns", casualties: "Éliminations", onlineMatches: "Matchs en ligne hors ligue",
  leagueMatches: "Matchs de ligue validés", cupMatches: "Matchs de coupe terminés",
  rostersPlayed: "Types de roster joués", accountDays: "Ancienneté du compte (jours)", elo: "ELO (coach classé)",
  kofiDonations: "Ko-fi — dons ponctuels", kofiSubscriptionPayments: "Ko-fi — paiements d’abonnement",
  kofiSupportPayments: "Ko-fi — total des soutiens (dons + abonnements)",
} as const;
type Metric = keyof typeof METRICS;
type Condition = { metric: Metric; operator: "gte" | "lte" | "eq"; value: number };
type Rule = { mode: "all" | "any"; conditions: Condition[] };
type Badge = { id: string; title: string; archived: boolean; ruleDefinition?: string | null; ruleEnabled?: boolean };
type Result = { scanned: number; eligible: { userId: string; coachName: string }[]; nextCursor: string | null; version: string; granted: number };
type Request = <T>(path: string, method?: string, data?: unknown) => Promise<T>;
const defaultCondition = (): Condition => ({ metric: "wins", operator: "gte", value: 10 });
const field = "w-full rounded border px-3 py-2 bg-white text-gray-900";
const button = "rounded border px-3 py-2 disabled:opacity-50";
function readRule(badge?: Badge): Rule {
  try { if (badge?.ruleDefinition) return JSON.parse(badge.ruleDefinition) as Rule; } catch { /* use safe default */ }
  return { mode: "all", conditions: [defaultCondition()] };
}

export default function BadgeRuleEditor({ badges, request, refresh, disabled }: {
  badges: Badge[]; request: Request; refresh: () => Promise<void>; disabled: boolean;
}) {
  const [id, setId] = useState("");
  const [rule, setRule] = useState<Rule>(() => readRule());
  const [enabled, setEnabled] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const badge = badges.find(b => b.id === id);
  const endpoint = "/admin/badges/" + encodeURIComponent(id) + "/rule";
  const locked = busy || disabled;
  function select(next: string) {
    const b = badges.find(item => item.id === next);
    setId(next); setRule(readRule(b)); setEnabled(!!b?.ruleEnabled);
    setDirty(false); setPreview(null); setMessage(""); setError("");
  }
  function change(next: Rule) { setRule(next); setDirty(true); setPreview(null); }
  function condition(index: number, patch: Partial<Condition>) {
    change({ ...rule, conditions: rule.conditions.map((c, i) => i === index ? { ...c, ...patch } : c) });
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Erreur inconnue"); }
    finally { setBusy(false); }
  }
  function save(remove = false) {
    void run(async () => {
      await request(endpoint, "PUT", { enabled: remove ? false : enabled, rule: remove ? null : rule });
      if (remove) { setEnabled(false); setRule(readRule()); }
      setDirty(false); setPreview(null);
      await refresh(); setMessage(remove ? "Règle supprimée." : "Règle enregistrée.");
    });
  }
  function showPreview(cursor?: string) {
    void run(async () => {
      setPreview(await request<Result>(endpoint + "/preview", "POST", { cursor }));
    });
  }
  function applyAll() {
    if (!preview || !window.confirm("Attribuer ce badge à tous les coachs actuellement éligibles ? Les anciennes attributions ne seront pas modifiées.")) return;
    const version = preview.version;
    void run(async () => {
      let cursor: string | undefined;
      let granted = 0;
      do {
        const result: Result = await request<Result>(endpoint + "/apply", "POST", { cursor, version });
        granted += result.granted;
        setMessage(granted + " attribution(s) effectuée(s)…");
        cursor = result.nextCursor ?? undefined;
      } while (cursor);
      setPreview(null); await refresh();
      setMessage(granted + " nouvelle(s) attribution(s).");
    });
  }

  return <section className="rounded border p-4 space-y-3">
    <h2 className="text-lg font-bold">Règles d’attribution</h2>
    <label className="block">Badge<select className={field} disabled={locked} value={id} onChange={e => select(e.target.value)}>
      <option value="">Choisir un badge</option>{badges.map(b => <option key={b.id} value={b.id}>{b.title}{b.archived ? " (archivé)" : ""}</option>)}
    </select></label>
    {badge && <>
      {badge.archived && <p>Un badge archivé ne peut pas être attribué.</p>}
      <label className="block">Combinaison<select className={field} disabled={locked} value={rule.mode} onChange={e => change({ ...rule, mode: e.target.value as Rule["mode"] })}>
        <option value="all">Toutes les conditions (ET)</option><option value="any">Au moins une condition (OU)</option>
      </select></label>
      {rule.conditions.map((c, index) => <div key={index} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto] items-end">
        <label>Métrique<select className={field} disabled={locked} value={c.metric} onChange={e => condition(index, { metric: e.target.value as Metric })}>{Object.entries(METRICS).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
        <label>Comparaison<select className={field} disabled={locked} value={c.operator} onChange={e => condition(index, { operator: e.target.value as Condition["operator"] })}><option value="gte">≥</option><option value="lte">≤</option><option value="eq">=</option></select></label>
        <label>Seuil<input className={field} type="number" step={1} min={0} max={10000000} disabled={locked} value={c.value} onChange={e => condition(index, { value: e.target.valueAsNumber })}/></label>
        <button type="button" className={button} disabled={locked || rule.conditions.length === 1} onClick={() => change({ ...rule, conditions: rule.conditions.filter((_, i) => i !== index) })}>Retirer</button>
      </div>)}
      <button type="button" className={button} disabled={locked || rule.conditions.length >= 10} onClick={() => change({ ...rule, conditions: [...rule.conditions, defaultCondition()] })}>Ajouter une condition</button>
      <label className="flex gap-2"><input type="checkbox" checked={enabled} disabled={locked || badge.archived} onChange={e => { setEnabled(e.target.checked); setDirty(true); setPreview(null); }}/>Activer l’attribution automatique</label>
      {rule.conditions.some(c => c.metric.startsWith("kofi")) && <p className="text-sm">Les soutiens Ko-fi rattachés au compte sont comptés, y compris les anciens dons. Au moins un paiement de soutien positif est requis, même avec une règle OU. Les achats ne comptent pas. Le coach doit autoriser l’affichage public depuis son espace Supporter.</p>}
      <p className="text-sm">Les attributions par règle sont permanentes. Un badge retiré manuellement ou déjà attribué ne sera pas remis automatiquement. Enregistrez une règle désactivée pour la tester sans déclencher le traitement de fond.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={locked || (badge.archived && enabled) || rule.conditions.some(c => !Number.isInteger(c.value) || c.value < 0 || c.value > 10000000)} onClick={() => save()}>Enregistrer la règle</button>
        <button type="button" className={button} disabled={locked || !badge.ruleDefinition} onClick={() => { if (window.confirm("Supprimer cette règle sans toucher aux badges attribués ?")) save(true); }}>Supprimer la règle</button>
        <button type="button" className={button} disabled={locked || dirty || !badge.ruleDefinition || badge.archived} onClick={() => showPreview()}>Prévisualiser</button>
      </div>
      {preview && <div className="border rounded p-3 space-y-2">
        <p>{preview.eligible.length} nouveau(x) coach(s) éligible(s) parmi {preview.scanned} examinés sur cette page.</p>
        <ul className="max-h-40 overflow-auto list-disc pl-5">{preview.eligible.map(c => <li key={c.userId}>{c.coachName}</li>)}</ul>
        <div className="flex flex-wrap gap-2">
          {preview.nextCursor && <button className={button} disabled={locked} onClick={() => showPreview(preview.nextCursor!)}>50 coachs suivants</button>}
          <button type="button" className="rounded bg-amber-700 text-white px-3 py-2 disabled:opacity-50" disabled={locked} onClick={applyAll}>Appliquer à tous les coachs éligibles</button>
        </div>
      </div>}
    </>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
