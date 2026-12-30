import Link from "next/link";
import { getServerApiBase, safeServerJson } from "../lib/serverApi";
import { BADGE_RARITY_LABELS, badgeRarityClass, badgeRarityLabel } from "../components/badge-rarity";

export const dynamic = "force-dynamic";
export const metadata = { title: "Galerie des distinctions | NuffleArena" };
const LIMIT = 24;
type Entry = { slug: string; title: string; description: string; icon: string; color: string; category: string; rarity: string; visibleHolders: number };
type Gallery = { badges: Entry[]; total: number; offset: number; limit: number };
export default async function BadgeGalleryPage({ searchParams }: { searchParams: { q?: string | string[]; rarity?: string | string[]; page?: string | string[] } }) {
  const q = typeof searchParams.q === "string" ? searchParams.q.trim().slice(0, 100) : "";
  const rarity = typeof searchParams.rarity === "string" && Object.prototype.hasOwnProperty.call(BADGE_RARITY_LABELS, searchParams.rarity) ? searchParams.rarity : "";
  const requested = typeof searchParams.page === "string" ? Number(searchParams.page) : 1;
  const page = Number.isInteger(requested) ? Math.max(1, Math.min(4167, requested)) : 1;
  const params = new URLSearchParams({ q, limit: String(LIMIT), offset: String((page - 1) * LIMIT), ...(rarity ? { rarity } : {}) });
  const data = await safeServerJson<Gallery>(getServerApiBase() + "/badges?" + params, { cache: "no-store" });
  const href = (n: number) => "/badges?" + new URLSearchParams({ q, rarity, page: String(n) });
  return <main className="mx-auto max-w-5xl p-4 sm:p-6 space-y-5">
    <header className="space-y-2"><h1 className="text-3xl font-bold font-heading">Galerie des distinctions</h1>
      <p>Les badges récompensent les exploits, les événements et la communauté de NuffleArena.</p>
      <nav className="flex flex-wrap gap-4 text-sm"><Link href="/coach" className="underline">Annuaire des coachs</Link><Link href="/me/badges" className="underline">Mes distinctions</Link></nav>
    </header>
    <form action="/badges" method="get" className="flex flex-wrap items-end gap-3">
      <label className="flex-1 min-w-40">Rechercher<input className="block w-full rounded border p-2 bg-white text-gray-900" name="q" maxLength={100} defaultValue={q} placeholder="Titre, description ou catégorie"/></label>
      <label>Rareté<select name="rarity" className="block rounded border p-2 bg-white text-gray-900" defaultValue={rarity}><option value="">Toutes</option>{Object.entries(BADGE_RARITY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <button className="bg-nuffle-bronze text-white rounded px-4 py-2">Filtrer</button>
    </form>
    {!data ? <p role="alert">Galerie momentanément indisponible.</p> : <>
      <p className="text-sm">{data.total} distinction(s) · Les compteurs ne concernent que les badges visibles sur les profils publics.</p>
      {!data.badges.length && <p>Aucune distinction trouvée.</p>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.badges.map(b => <li key={b.slug} className="rounded-xl border-2 p-4 space-y-3" style={{ borderColor: b.color }}>
        <div className="flex gap-3 items-center"><span aria-hidden className="text-4xl">{b.icon}</span><div className="min-w-0"><h2 className="font-bold break-words">{b.title}</h2><span className={"inline-block px-2 py-1 rounded-full text-xs font-medium " + badgeRarityClass(b.rarity)}>{badgeRarityLabel(b.rarity)}</span></div></div>
        {b.description && <p className="text-sm break-words">{b.description}</p>}
        <div className="flex justify-between gap-2 text-xs opacity-80"><span className="break-all">{b.category}</span><span>{b.visibleHolders} coach(s) visible(s)</span></div>
      </li>)}</ul>
      <nav aria-label="Pagination" className="flex justify-between">{page > 1 ? <Link className="underline" href={href(page - 1)}>Précédent</Link> : <span/>}<span>Page {page}</span>{page * LIMIT < data.total ? <Link className="underline" href={href(page + 1)}>Suivant</Link> : <span/>}</nav>
    </>}
  </main>;
}
