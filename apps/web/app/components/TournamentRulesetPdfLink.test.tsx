import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TournamentRulesetPdfLink } from "./TournamentRulesetPdfLink";

describe("TournamentRulesetPdfLink", () => {
  it("propose le PDF public de la version sélectionnée", () => {
    render(<TournamentRulesetPdfLink slug="naf_world_cup_2027_v3_2" />);
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "/documents/rulesets/NAF-WC-2027-Rules-Pack-v3p2-Web.pdf",
    );
  });
  it("ne propose pas V3.2 pour une version historique", () => {
    render(<TournamentRulesetPdfLink slug="naf_world_cup_2027_v3" />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
