import { Metadata } from 'next';

export const metadata: Metadata = {
  title: "Rosters Blood Bowl et création d’équipe gratuite",
  description: "Comparez les postes et budgets des rosters Blood Bowl Saison 3 et Saison 2. Créez votre équipe, préparez un tournoi NAF et partagez votre composition.",
  keywords: [
    "Blood Bowl",
    "Rosters",
    "Équipes",
    "Tier I",
    "Tier II",
    "Tier III",
    "NAF",
    "Nuffle Arena",
  ],
  openGraph: {
    title: "Rosters Blood Bowl et création d’équipe gratuite - Nuffle Arena",
    description: "Découvrez tous les rosters Blood Bowl disponibles. Explorez les équipes officielles et NAF.",
    type: "website",
  },
};

export default function TeamsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

