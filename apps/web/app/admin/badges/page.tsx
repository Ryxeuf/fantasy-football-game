"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { API_BASE } from "../../auth-client";
import BadgeRuleEditor from "./BadgeRuleEditor";
import BadgeIconSelect from "./BadgeIconSelect";
import { BADGE_RARITY_LABELS, badgeRarityLabel, type BadgeRarity } from "../../components/badge-rarity";

type BadgeInput = {
  slug: string; title: string; description: string; icon: string; color: string;
  rarity: BadgeRarity; discoverable: boolean; category: string; sortOrder: number; isPublic: boolean; archived: boolean;
};
type Badge = BadgeInput & { id: string; ruleDefinition?: string | null; ruleEnabled?: boolean; _count?: { awards: number } };
type Award = { id: string; badgeId: string; badge: Badge; awardedAt: string; source?: string; reason: string | null; expiresAt: string | null };
type Coach = { id: string; coachName: string };
type CoachDetail = { user: Coach; awards: Award[] };
const EMPTY: BadgeInput = { slug: "", title: "", description: "", icon: "🏅", color: "#C89B3C", rarity: "common", discoverable: true, category: "community", sortOrder: 0, isPublic: true, archived: false };
const field = "w-full border rounded px-3 py-2 bg-white text-gray-900";
const primary = "px-4 py-2 rounded bg-amber-700 text-white disabled:opacity-50";
const secondary = "px-3 py-2 rounded border border-gray-400 disabled:opacity-50";

async function request<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(API_BASE + path, {
    method, cache: "no-store",
    headers: { Authorization: token ? "Bearer " + token : "", "Content-Type": "application/json" },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "Erreur " + res.status);
  return result as T;
}

export default function AdminBadgesPage() {
  const [badges, setBadges] = useState<Badge[]>([]);
  const [draft, setDraft] = useState<BadgeInput>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [detail, setDetail] = useState<CoachDetail | null>(null);
  const [search, setSearch] = useState("");
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [selectedBadge, setSelectedBadge] = useState("");
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const data = await request<{ badges: Badge[] }>("/admin/badges");
    setBadges(data.badges);
  }, []);
  const loadCoach = useCallback(async (id: string) => {
    const data = await request<CoachDetail>("/admin/badges/coaches/" + encodeURIComponent(id));
    setDetail(data);
    setSelectedBadge("");
    setReason("");
    setExpiry("");
  }, []);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("userId");
    void Promise.all([refresh(), ...(id ? [loadCoach(id)] : [])])
      .catch(e => setError(String(e.message))).finally(() => setLoading(false));
  }, [refresh, loadCoach]);

  function edit(b: Badge) {
    const { slug, title, description, icon, color, category, sortOrder, isPublic, archived, rarity, discoverable } = b;
    setDraft({ slug, title, description, icon, color, category, sortOrder, isPublic, archived, rarity: rarity ?? "common", discoverable: discoverable ?? true });
    setEditing(b.id);
    setMessage("");
  }
  function reset() { setDraft(EMPTY); setEditing(null); }
  async function run(action: () => Promise<void>, success: string) {
    setPending(true); setError(""); setMessage("");
    try { await action(); setMessage(success); }
    catch (e) { setError(e instanceof Error ? e.message : "Erreur inconnue"); }
    finally { setPending(false); }
  }
  function save(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      if (editing) {
        const { slug: _slug, ...patch } = draft;
        await request("/admin/badges/" + encodeURIComponent(editing), "PATCH", patch);
      } else {
        await request("/admin/badges", "POST", draft);
      }
      await refresh();
      if (detail) await loadCoach(detail.user.id);
      reset();
    }, "Badge enregistré.");
  }
  function find(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const result = await request<{ users: Coach[] }>("/admin/users?limit=20&search=" + encodeURIComponent(search.trim()));
      setCoaches(result.users);
    }, "Recherche terminée.");
  }
  function grant(e: FormEvent) {
    e.preventDefault();
    if (!detail || !selectedBadge) return;
    const userId = detail.user.id;
    void run(async () => {
      await request("/admin/badges/coaches/" + encodeURIComponent(userId) + "/" + encodeURIComponent(selectedBadge), "POST", {
        reason, ...(expiry ? { expiresAt: new Date(expiry).toISOString() } : {}),
      });
      await loadCoach(userId); await refresh();
    }, "Badge attribué.");
  }
  function revoke(award: Award) {
    if (!detail || !window.confirm("Retirer le badge « " + award.badge.title + " » à ce coach ?")) return;
    const userId = detail.user.id;
    void run(async () => {
      await request("/admin/badges/coaches/" + encodeURIComponent(userId) + "/" + encodeURIComponent(award.badgeId), "DELETE");
      await loadCoach(userId); await refresh();
    }, "Badge retiré.");
  }
  const available = badges.filter(b => !b.archived && !detail?.awards.some(a => a.badgeId === b.id));
  const disabled = pending || loading;
  return (
    <main className="space-y-6 p-2 sm:p-4">
      <h1 className="text-2xl font-bold">Badges des coachs</h1>
      {error && <p role="alert" className="text-red-700 bg-red-50 p-3 rounded">{error}</p>}
      {message && <p role="status" className="text-green-700 bg-green-50 p-3 rounded">{message}</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded border p-4 space-y-3">
          <h2 className="font-bold text-lg">Catalogue</h2>
          {loading && <p>Chargement…</p>}
          {!loading && badges.length === 0 && <p>Aucun badge créé.</p>}
          {badges.map(b => (
            <div key={b.id} className="flex items-center justify-between gap-2 border-b pb-2">
              <div className="min-w-0">
                <span style={{ borderColor: b.color }} className="inline-block border-2 rounded-full p-1 mr-2">{b.icon}</span>
                <strong>{b.title}</strong>
                <p className="text-sm break-words">{b.slug} · {badgeRarityLabel(b.rarity)}{b.discoverable === false ? " · Secret" : ""} · {b._count?.awards ?? 0} attribution(s){b.archived ? " · Archivé" : ""}{!b.isPublic ? " · Privé" : ""}{b.ruleEnabled ? " · Règle active" : ""}</p>
              </div>
              <button type="button" className={secondary} disabled={disabled} onClick={() => edit(b)}>Modifier</button>
            </div>
          ))}
          <button type="button" className={secondary} disabled={disabled} onClick={reset}>Nouveau badge</button>
        </section>
        <section className="rounded border p-4">
          <h2 className="font-bold text-lg mb-3">{editing ? "Modifier le badge" : "Créer un badge"}</h2>
          <form className="space-y-3" onSubmit={save}>
            <label className="block">Titre<input className={field} required maxLength={80} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })}/></label>
            <label className="block">Slug (stable)<input className={field} required disabled={!!editing} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={64} value={draft.slug} onChange={e => setDraft({ ...draft, slug: e.target.value })}/></label>
            <label className="block">Description<textarea className={field} maxLength={500} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })}/></label>
            <div className="grid grid-cols-2 gap-3">
              <BadgeIconSelect value={draft.icon} onChange={icon => setDraft(current => ({ ...current, icon }))} disabled={disabled} className={field}/>
              <label>Couleur<input className="block w-full h-10" type="color" value={draft.color} onChange={e => setDraft({ ...draft, color: e.target.value })}/></label>
              <label>Catégorie<input className={field} required maxLength={50} value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}/></label>
              <label>Ordre<input className={field} required type="number" min={0} max={10000} value={draft.sortOrder} onChange={e => setDraft({ ...draft, sortOrder: Number(e.target.value) })}/></label>
            </div>
            <label className="block">Rareté<select className={field} value={draft.rarity} onChange={e => setDraft({ ...draft, rarity: e.target.value as BadgeRarity })}>{Object.entries(BADGE_RARITY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label className="flex gap-2"><input type="checkbox" checked={draft.discoverable} onChange={e => setDraft({ ...draft, discoverable: e.target.checked })}/>Afficher dans la galerie publique (décocher pour un badge surprise)</label>
            <label className="flex gap-2"><input type="checkbox" checked={draft.isPublic} onChange={e => setDraft({ ...draft, isPublic: e.target.checked })}/>Visible publiquement</label>
            <label className="flex gap-2"><input type="checkbox" checked={draft.archived} onChange={e => setDraft({ ...draft, archived: e.target.checked })}/>Archivé (masque le badge et bloque les nouvelles attributions)</label>
            <div className="flex gap-2 items-center p-2 border rounded" style={{ borderColor: draft.color }}>
              <span className="text-2xl">{draft.icon}</span><div><strong>{draft.title || "Aperçu"}</strong><p className="text-sm">{draft.description}</p></div>
            </div>
            <button type="submit" className={primary} disabled={disabled}>Enregistrer</button>
          </form>
        </section>
      </div>
      <BadgeRuleEditor badges={badges} request={request} refresh={refresh} disabled={disabled}/>
      <section className="rounded border p-4 space-y-3">
        <h2 className="text-lg font-bold">Attribution manuelle</h2>
        <form className="flex flex-wrap gap-2" onSubmit={find}>
          <label className="flex-1">Rechercher un coach<input className={field} placeholder="Pseudo ou e-mail" required value={search} onChange={e => setSearch(e.target.value)}/></label>
          <button className={secondary} disabled={disabled} type="submit">Rechercher</button>
        </form>
        {coaches.length > 0 && <ul className="flex flex-wrap gap-2">{coaches.map(c => <li key={c.id}><button className={secondary} disabled={disabled} onClick={() => void run(() => loadCoach(c.id), "Coach sélectionné.")}>{c.coachName || c.id}</button></li>)}</ul>}
        {detail && <div className="space-y-3">
          <h3 className="font-semibold">{detail.user.coachName}</h3>
          {detail.awards.length === 0 && <p>Aucun badge attribué.</p>}
          {detail.awards.map(a => <div key={a.id} className="flex justify-between gap-2 border-b py-2">
            <div><p>{a.badge.icon} <strong>{a.badge.title}</strong></p><p className="text-sm">{a.source === "kofi" ? "Soutien Ko-fi (consentement public requis)" : a.source === "rule" ? "Automatique" : "Manuel"} · Attribué le {new Date(a.awardedAt).toLocaleDateString("fr-FR")}{a.expiresAt ? " · Expiration " + new Date(a.expiresAt).toLocaleDateString("fr-FR") : " · Permanent"}{a.badge.archived ? " · Archivé" : ""}</p>{a.reason && <p className="text-sm">{a.reason}</p>}</div>
            <button className={secondary} disabled={disabled} onClick={() => revoke(a)}>Retirer</button>
          </div>)}
          <form onSubmit={grant} className="space-y-2">
            <label className="block">Badge<select className={field} required value={selectedBadge} onChange={e => setSelectedBadge(e.target.value)}><option value="">Choisir un badge</option>{available.map(b => <option key={b.id} value={b.id}>{b.icon} {b.title}</option>)}</select></label>
            <label className="block">Motif interne<input className={field} maxLength={500} value={reason} onChange={e => setReason(e.target.value)}/></label>
            <label className="block">Expiration facultative<input className={field} type="datetime-local" value={expiry} onChange={e => setExpiry(e.target.value)}/></label>
            <button type="submit" className={primary} disabled={disabled || !selectedBadge}>Attribuer le badge</button>
          </form>
        </div>}
      </section>
    </main>
  );
}
