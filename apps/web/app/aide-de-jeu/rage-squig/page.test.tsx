import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RageSquigPage, { metadata } from "./page";

describe("fiche Rage de Squig", () => {
  it("affiche le schéma, son attribution et un accès à l'image originale", () => {
    render(<RageSquigPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Rage de Squig");
    const link = screen.getByRole("link", { name: "Télécharger le schéma" });
    const asset = link.getAttribute("href")!;
    expect(asset).toBe("/images/aide-de-jeu/rage-squig.webp");
    expect(existsSync(resolve(__dirname, "../../../public", asset.slice(1)))).toBe(true);
    expect(screen.getByRole("img", { name: /Arbre de décision/ }).getAttribute("src")).toBe(asset);
    expect(screen.getByText(/Schéma original : Ombrelame/)).toBeTruthy();
  });

  it("explique les branches et renvoie vers les fiches de traits", () => {
    render(<RageSquigPage />);
    expect(screen.getByText("3+")).toBeTruthy();
    expect(screen.getByText("1 ou 2")).toBeTruthy();
    expect(screen.getByText(/le Squig devient Distrait/)).toBeTruthy();
    expect(screen.getByText(/turnover !/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Maîtrise de Squig" }).getAttribute("href")).toBe("/skills/squig-restraint");
    expect(screen.getByRole("link", { name: "fiche Rage de Squig" }).getAttribute("href")).toBe("/skills/squig-rage");
    expect(String(metadata.alternates?.canonical)).toMatch(/\/aide-de-jeu\/rage-squig$/);
  });
});
