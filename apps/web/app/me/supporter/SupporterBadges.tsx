"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "../../lib/api-client";

type Badge = { slug: string; title: string; icon: string; color: string; description: string };
type Preferences = { publicSupporterBadges: boolean; badges: Badge[] };

export default function SupporterBadges() {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Preferences>("/auth/me/supporter-badges").then(data => { if (!cancelled) setPrefs(data); })
      .catch(() => { if (!cancelled) setError("Impossible de charger les distinctions."); });
    return () => { cancelled = true; };
  }, []);
  async function toggle(next: boolean) {
    setSaving(true); setError(""); setSaved(false);
    try {
      const result = await apiRequest<{ publicSupporterBadges: boolean }>("/auth/me/supporter-badges", {
        method: "PUT", body: JSON.stringify({ publicSupporterBadges: next }),
      });
      setPrefs(current => current ? { ...current, publicSupporterBadges: result.publicSupporterBadges } : current);
      setSaved(true);
    } catch { setError("La préférence n’a pas pu être enregistrée."); }
    finally { setSaving(false); }
  }

  return <section className="mt-6 space-y-3 rounded border border-slate-800 bg-slate-900 p-4">
    <h2 className="text-lg font-semibold">Mes distinctions Ko-fi</h2>
    <p className="text-sm text-slate-400">Un don ponctuel peut débloquer une distinction, même sans abonnement. Aucun montant ni détail du don n’est affiché sur ton profil.</p>
    {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
    {!prefs && !error && <p>Chargement…</p>}
    {prefs && <>
      {prefs.badges.length ? <ul className="space-y-2">{prefs.badges.map(b => <li key={b.slug} className="rounded border p-2" style={{ borderColor: b.color }}>
        <span className="mr-2">{b.icon}</span><strong>{b.title}</strong><p className="text-sm text-slate-400">{b.description}</p>
      </li>)}</ul> : <p className="text-sm">Aucune distinction Ko-fi pour le moment.</p>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={prefs.publicSupporterBadges} disabled={saving} onChange={e => void toggle(e.target.checked)}/>
        J’autorise l’affichage public de mes distinctions Ko-fi sur mon profil de coach.
      </label>
      <p className="text-xs text-slate-400">Tu peux retirer ton autorisation à tout moment. Un profil privé reste privé.</p>
      {saved && <p role="status" className="text-emerald-300 text-sm">Préférence enregistrée.</p>}
    </>}
  </section>;
}
