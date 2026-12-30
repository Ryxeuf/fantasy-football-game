"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { badgeRarityLabel } from "../../components/badge-rarity";
import { apiRequest } from "../../lib/api-client";

type Badge = { slug: string; title: string; description: string; icon: string; color: string; category: string; rarity?: string; awardedAt: string; canFeature: boolean; requiresConsent: boolean };
type Collection = { badges: Badge[]; featuredSlugs: string[]; maxFeatured: number; privateProfile: boolean };

export default function MyBadgesPage() {
  const [collection, setCollection] = useState<Collection | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let cancelled = false;
    apiRequest<Collection>("/me/badges").then(result => {
      if (!cancelled) { setCollection(result); setSelected(result.featuredSlugs); }
    }).catch(() => { if (!cancelled) setError("Impossible de charger tes distinctions."); });
    return () => { cancelled = true; };
  }, []);

  function toggle(slug: string) {
    setSaved(false);
    setSelected(current => current.includes(slug) ? current.filter(s => s !== slug) :
      current.length < (collection?.maxFeatured ?? 3) ? [...current, slug] : current);
  }
  function move(index: number, delta: number) {
    setSaved(false);
    setSelected(current => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current]; [next[index], next[target]] = [next[target], next[index]]; return next;
    });
  }
  async function save() {
    setBusy(true); setError(""); setSaved(false);
    try {
      const result = await apiRequest<{ featuredSlugs: string[] }>("/me/badges/featured", {
        method: "PUT", body: JSON.stringify({ slugs: selected }),
      });
      setSelected(result.featuredSlugs);
      setCollection(current => current ? { ...current, featuredSlugs: result.featuredSlugs } : current);
      setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Impossible d’enregistrer."); }
    finally { setBusy(false); }
  }
  const dirty = JSON.stringify(selected) !== JSON.stringify(collection?.featuredSlugs ?? []);
  return <main className="mx-auto max-w-4xl p-4 sm:p-6 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Mes distinctions</h1>
      <div className="flex gap-3"><Link href="/badges" className="underline text-sm">Galerie publique</Link><Link href="/me/profile" className="underline text-sm">Mon profil</Link></div>
    </div>
    {error && <p role="alert" className="text-red-700 bg-red-50 p-3 rounded">{error}</p>}
    {!collection && !error && <p>Chargement…</p>}
    {collection && <>
      {collection.privateProfile && <p className="rounded border p-3 text-sm">Ton profil est privé. Tes favoris restent configurables, mais aucun badge n’est visible publiquement.</p>}
      <section className="rounded border p-4 space-y-3">
        <h2 className="font-bold text-lg">Badges mis en avant ({selected.length}/{collection.maxFeatured})</h2>
        <p className="text-sm">Choisis tes préférés et leur ordre d’affichage sur ton profil de coach.</p>
        {selected.length === 0 && <p className="text-sm opacity-75">Aucun badge épinglé.</p>}
        <ol className="space-y-2">{selected.map((slug, index) => {
          const badge = collection.badges.find(b => b.slug === slug);
          if (!badge) return null;
          return <li key={slug} className="flex flex-wrap items-center gap-2 rounded border p-2" style={{ borderColor: badge.color }}>
            <span className="text-2xl" aria-hidden>{badge.icon}</span><strong className="flex-1">{badge.title}</strong>
            <button type="button" className="border rounded px-2 py-1 disabled:opacity-40" aria-label={"Monter " + badge.title} disabled={busy || index === 0} onClick={() => move(index, -1)}>↑</button>
            <button type="button" className="border rounded px-2 py-1 disabled:opacity-40" aria-label={"Descendre " + badge.title} disabled={busy || index === selected.length - 1} onClick={() => move(index, 1)}>↓</button>
            <button type="button" className="border rounded px-2 py-1" disabled={busy} onClick={() => toggle(slug)}>Retirer</button>
          </li>;
        })}</ol>
        <button type="button" disabled={busy || !dirty} onClick={() => void save()} className="rounded bg-amber-700 text-white px-4 py-2 disabled:opacity-50">Enregistrer mes favoris</button>
        {saved && <p role="status" className="text-green-700">Favoris enregistrés.</p>}
      </section>
      <section className="space-y-3">
        <h2 className="font-bold text-lg">Mes badges ({collection.badges.length})</h2>
        {collection.badges.length === 0 && <p>Tu n’as pas encore reçu de distinction.</p>}
        <ul className="grid gap-3 sm:grid-cols-2">{collection.badges.map(b => {
          const pinned = selected.includes(b.slug);
          return <li key={b.slug} className="rounded border p-3 space-y-2" style={{ borderColor: b.color }}>
            <div className="flex gap-3 items-center"><span aria-hidden className="text-3xl">{b.icon}</span><div><strong>{b.title}</strong><p className="text-sm">{b.description}</p></div></div>
            <p className="text-xs opacity-70">{badgeRarityLabel(b.rarity)} · Obtenu le {new Date(b.awardedAt).toLocaleDateString("fr-FR")}</p>
            {b.canFeature ? <button type="button" aria-pressed={pinned} className="border rounded px-3 py-1 disabled:opacity-40" disabled={busy || (!pinned && selected.length >= collection.maxFeatured)} onClick={() => toggle(b.slug)}>{pinned ? "★ Épinglé" : "☆ Épingler"}</button> :
              <p className="text-sm">Affichage public désactivé. <Link className="underline" href="/me/supporter">Gérer mon consentement Ko-fi</Link></p>}
          </li>;
        })}</ul>
      </section>
    </>}
  </main>;
}
