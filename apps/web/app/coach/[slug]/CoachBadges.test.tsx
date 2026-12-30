// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CoachBadges from "./CoachBadges";

describe("CoachBadges", () => {
  it("does not render a section for a coach without distinctions", () => {
    const { container } = render(<CoachBadges badges={[]} />);
    expect(container.firstChild).toBeNull();
  });
  it("shows a badge and its description", () => {
    render(<CoachBadges badges={[{ slug: "founder", title: "Soutien fondateur", description: "Merci !", color: "#C89B3C", icon: "☕", category: "community", awardedAt: "2026-12-29T12:00:00Z" }]} />);
    expect(screen.getByText("Soutien fondateur")).toBeTruthy();
    expect(screen.getByText("Merci !")).toBeTruthy();
  });
});

it("displays favorites in the selected order, without duplicating them in the other badges", () => {
  const badge = (slug: string, featuredRank?: number) => ({ slug, title: slug, description: "", icon: "🏅", color: "#C89B3C", category: "community", awardedAt: "2026-12-29T12:00:00Z", featuredRank });
  render(<CoachBadges badges={[badge("other"), badge("second", 2), badge("first", 1)]}/>);
  const featured = within(screen.getByRole("list", { name: "Badges mis en avant" }));
  expect(featured.getAllByRole("listitem").map(li => li.textContent)).toEqual([expect.stringContaining("first"), expect.stringContaining("second")]);
  expect(within(screen.getByRole("list", { name: "Autres badges" })).getAllByRole("listitem")).toHaveLength(1);
});
