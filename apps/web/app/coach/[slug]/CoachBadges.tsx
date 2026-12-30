export interface PublicCoachBadge {
  slug: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  awardedAt: string;
  featuredRank?: number;
}

export default function CoachBadges({ badges }: { badges: PublicCoachBadge[] }) {
  if (badges.length === 0) return null;
  const featured = badges.filter(b => b.featuredRank !== undefined).sort((a, b) => a.featuredRank! - b.featuredRank!);
  const others = badges.filter(b => b.featuredRank === undefined);
  const renderBadge = (b: PublicCoachBadge) => (
    <li key={b.slug} className="flex gap-3 items-center border rounded-lg p-3" style={{ borderColor: b.color }}>
      <span aria-hidden className="text-3xl shrink-0">{b.icon}</span>
      <div className="min-w-0">
        <p className="font-semibold break-words">{b.title}</p>
        {b.description && <p className="text-sm break-words">{b.description}</p>}
        <time className="text-xs opacity-70" dateTime={b.awardedAt}>{new Date(b.awardedAt).toLocaleDateString("fr-FR", { timeZone: "UTC" })}</time>
      </div>
    </li>
  );
  return (
    <section aria-label="Distinctions communautaires" className="rounded-xl border p-4 space-y-3">
      <h2 className="text-lg font-bold">Badges du coach</h2>
      {featured.length > 0 && <div className="space-y-2">
        <h3 className="font-semibold">★ Mis en avant</h3>
        <ul aria-label="Badges mis en avant" className="grid gap-3 sm:grid-cols-3">{featured.map(renderBadge)}</ul>
      </div>}
      {others.length > 0 && <ul aria-label="Autres badges" className="grid grid-cols-1 sm:grid-cols-2 gap-3">{others.map(renderBadge)}</ul>}
    </section>
  );
}
