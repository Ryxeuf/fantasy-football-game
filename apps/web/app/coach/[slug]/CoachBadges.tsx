export interface PublicCoachBadge {
  slug: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  awardedAt: string;
}

export default function CoachBadges({ badges }: { badges: PublicCoachBadge[] }) {
  if (badges.length === 0) return null;
  return (
    <section aria-label="Distinctions communautaires" className="rounded-xl border p-4 space-y-3">
      <h2 className="text-lg font-bold">Badges du coach</h2>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {badges.map(b => (
          <li key={b.slug} className="flex gap-3 items-center border rounded-lg p-3" style={{ borderColor: b.color }}>
            <span aria-hidden className="text-3xl shrink-0">{b.icon}</span>
            <div className="min-w-0">
              <p className="font-semibold break-words">{b.title}</p>
              {b.description && <p className="text-sm break-words">{b.description}</p>}
              <time className="text-xs opacity-70" dateTime={b.awardedAt}>{new Date(b.awardedAt).toLocaleDateString("fr-FR", { timeZone: "UTC" })}</time>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
