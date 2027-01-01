import { describe, it, expect } from "vitest";
import { audit, compare, seedSkills } from "./s3-audit";
describe("RULES-01", () => {
  it("ne confond pas déclaration et effet", async () => {
    const report = await audit(seedSkills, true);
    expect(report).toMatch(/bullseye .*registre.*effet à localiser/);
    expect(report).toMatch(/frenzy .*appel.*test.*partiel/);
    expect(report).toContain("Deux dispersions");
  });
  it("signale les écarts du compendium", () => {
    const ref = seedSkills.find((s) => s.slug === "strong-arm")!;
    expect(compare(undefined, ref)).toBe("absente");
    expect(
      compare(
        { ...ref, description: "ancienne règle", requiredSkills: null },
        ref,
      ),
    ).toBe("texte, prérequis");
  });
});
