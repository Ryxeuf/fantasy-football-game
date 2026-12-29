// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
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
