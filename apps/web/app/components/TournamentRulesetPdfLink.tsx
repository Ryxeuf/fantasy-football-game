/** Documents officiels versionnés et servis directement par Next.js (public/). */
const NAF_WC_2027_V3_2_PDF =
  "/documents/rulesets/NAF-WC-2027-Rules-Pack-v3p2-Web.pdf";

export function TournamentRulesetPdfLink({ slug }: { slug?: string | null }) {
  if (slug !== "naf_world_cup_2027_v3_2") return null;
  return (
    <a
      href={NAF_WC_2027_V3_2_PDF}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1 block text-xs font-medium text-blue-700 underline"
      data-testid="tournament-ruleset-pdf"
    >
      Rules Pack V3.2 (PDF)
    </a>
  );
}
