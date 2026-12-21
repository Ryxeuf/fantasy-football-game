import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://nufflearena.fr";
const DIAGRAM = "/images/aide-de-jeu/rage-squig.webp";
const TITLE = "Rage de Squig : le guide de survie du coach";
const DESCRIPTION =
  "Comprenez la Rage de Squig en Blood Bowl (saison 3) : jet d'activation, blocage obligatoire, coéquipier plaqué et turnover, avec le schéma d'Ombrelame.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${BASE_URL}/aide-de-jeu/rage-squig` },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: `${BASE_URL}/aide-de-jeu/rage-squig`,
    type: "article",
    images: [{ url: `${BASE_URL}${DIAGRAM}`, width: 1665, height: 944 }],
  },
};

export default function RageSquigPage(): JSX.Element {
  return (
    <article lang="fr" className="space-y-6 pb-8">
      <Link
        href="/aide-de-jeu"
        className="inline-flex items-center gap-2 text-sm font-semibold text-nuffle-bronze hover:text-nuffle-gold hover:underline"
      >
        ← Retour à l&apos;aide de jeu
      </Link>
      <header className="rounded-3xl border border-nuffle-bronze/25 bg-gradient-to-br from-nuffle-anthracite to-[#2c2620] px-5 py-8 sm:px-10 sm:py-11">
        <p className="font-subtitle text-xs font-bold uppercase tracking-[0.2em] text-nuffle-gold">
          Blood Bowl · Saison 3 · Traits
        </p>
        <h1 className="mt-3 font-heading text-3xl font-bold leading-tight text-nuffle-ivory sm:text-4xl">
          {TITLE}
        </h1>
        <p className="mt-4 leading-relaxed text-nuffle-ivory/85">
          Félicitations, coach ! Vous avez recruté une boule de dents montée sur
          ressorts. Le problème ? Elle a autant de notions de tactique que de
          respect pour la couleur de votre maillot. Avant de lui confier un plan
          de jeu, mieux vaut comprendre sa Rage de Squig.
        </p>
      </header>

      <p className="leading-relaxed text-nuffle-anthracite/80">
        Le principe est simple : lorsque le Squig s&apos;active, un jet de dé
        peut décider s&apos;il écoute son coach, mord l&apos;adversaire ou se
        retourne contre un copain. Le schéma ci-dessous permet de suivre le bon
        chemin sans interrompre le match pour un débat de vestiaire.
      </p>

      <section aria-labelledby="schema-title" className="rounded-2xl border border-nuffle-bronze/20 bg-white p-3 shadow-sm sm:p-5">
        <h2 id="schema-title" className="mb-3 font-heading text-2xl font-bold text-nuffle-anthracite">
          Le schéma de résolution
        </h2>
        <figure>
          <a href={DIAGRAM} target="_blank" rel="noopener noreferrer" aria-label="Agrandir le schéma de Rage Squig (nouvel onglet)">
            <Image
              src={DIAGRAM}
              width={1665}
              height={944}
              sizes="(max-width: 768px) 100vw, 720px"
              unoptimized
              alt="Arbre de décision de la Rage de Squig, du jet de D6 à la poursuite de l’activation, au blocage, à l’état Distrait ou au turnover. Les étapes sont détaillées dans le texte ci-dessous."
              className="h-auto w-full rounded-lg border border-nuffle-bronze/20"
            />
          </a>
          <figcaption className="mt-3 text-xs leading-relaxed text-nuffle-anthracite/65">
            Schéma original : Ombrelame. Mise en forme : Nuffle Arena.
          </figcaption>
        </figure>
        <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold text-nuffle-bronze">
          <a href={DIAGRAM} target="_blank" rel="noopener noreferrer" className="hover:underline">
            Ouvrir en grand ↗
          </a>
          <a href={DIAGRAM} download="rage-squig.webp" className="hover:underline">
            Télécharger le schéma
          </a>
        </div>
      </section>

      <section aria-labelledby="lecture-title" className="space-y-4">
        <h2 id="lecture-title" className="font-heading text-2xl font-bold text-nuffle-anthracite">
          Comment lire le schéma ?
        </h2>
        <ol className="space-y-3">
          <li className="rounded-2xl border border-nuffle-bronze/20 bg-white p-5">
            <h3 className="font-heading text-lg font-bold text-nuffle-anthracite">1. Le D6 de la bonne humeur</h3>
            <p className="mt-2 text-sm leading-relaxed text-nuffle-anthracite/80">
              Au début de l&apos;activation, avant de déclarer une action, lancez
              1D6. Sur <strong>3+</strong>, le Squig coopère : poursuivez
              son activation et déclarez votre action normalement. Sur <strong>1
              ou 2</strong>, suivez la branche de la rage. Nuffle vient de
              reprendre le tableau tactique.
            </p>
          </li>
          <li className="rounded-2xl border border-nuffle-bronze/20 bg-white p-5">
            <h3 className="font-heading text-lg font-bold text-nuffle-anthracite">2. Un adversaire à portée de crocs ?</h3>
            <p className="mt-2 text-sm leading-relaxed text-nuffle-anthracite/80">
              Cherchez un adversaire debout adjacent que le Squig peut bloquer.
              Si le Squig est debout, ou peut utiliser Rétablissement pour
              effectuer ce blocage, il doit déclarer une action de Blocage
              contre cet adversaire. Résolvez le blocage, puis son activation
              prend fin. Ce n&apos;est pas un Blitz gratuit !
            </p>
            <p className="mt-2 text-sm leading-relaxed text-nuffle-anthracite/80">
              S&apos;il n&apos;existe pas de cible valable ou si le Squig ne
              peut pas effectuer le blocage, passez à l&apos;étape suivante.
            </p>
          </li>
          <li className="rounded-2xl border border-nuffle-bronze/20 bg-white p-5">
            <h3 className="font-heading text-lg font-bold text-nuffle-anthracite">3. Le travail d&apos;équipe, version Squig</h3>
            <p className="mt-2 text-sm leading-relaxed text-nuffle-anthracite/80">
              Vérifiez si un coéquipier debout est adjacent. Vous pouvez choisir
              de le faire Plaquer par le Squig. Il est immédiatement plaqué au
              sol : ce n&apos;est pas une action de Blocage contre lui.
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-nuffle-anthracite/80">
              <li><strong>Le coéquipier ne porte pas le ballon :</strong> le Squig peut poursuivre son activation et déclarer son action.</li>
              <li><strong>Le coéquipier porte le ballon :</strong> turnover ! Le tour de l&apos;équipe prend fin. Le responsable de la sécurité du ballon est prié de revoir sa stratégie.</li>
              <li><strong>Aucun coéquipier debout adjacent, ou vous refusez de le plaquer :</strong> le Squig devient Distrait (Déconcentré dans la fiche du trait) et son activation prend fin.</li>
            </ul>
          </li>
        </ol>
      </section>

      <aside className="rounded-2xl border border-nuffle-gold/35 bg-nuffle-ivory/60 p-5">
        <h2 className="font-heading text-xl font-bold text-nuffle-anthracite">Le coin du coach : mieux vaut prévenir que guérir</h2>
        <p className="mt-2 text-sm leading-relaxed text-nuffle-anthracite/80">
          Avant même de lancer le dé du schéma, pensez à la{" "}
          <Link href="/skills/squig-restraint" className="font-semibold text-nuffle-bronze underline">
            Maîtrise de Squig
          </Link>
          {" "}: un coéquipier situé à 3 cases ou moins d&apos;un joueur debout
          doté de ce trait n&apos;a pas à faire son jet de Rage de Squig et
          s&apos;active normalement. Gardez donc vos Gardiens à proximité et
          évitez de laisser le porteur du ballon à côté d&apos;un Squig isolé.
          Vos Gobelins vous remercieront. Enfin, ceux qui pourront encore parler.
        </p>
      </aside>

      <p className="text-sm leading-relaxed text-nuffle-anthracite/70">
        Cette fiche est une aide à la résolution sur table. Retrouvez également
        les précisions du trait, notamment l&apos;exception pour Chaîne et Boulet,
        dans la{" "}
        <Link href="/skills/squig-rage" className="font-semibold text-nuffle-bronze underline">
          fiche Rage de Squig
        </Link>
        , ainsi que les autres règles dans le{" "}
        <Link href="/compendium" className="font-semibold text-nuffle-bronze underline">
          compendium
        </Link>
        .
      </p>
    </article>
  );
}
