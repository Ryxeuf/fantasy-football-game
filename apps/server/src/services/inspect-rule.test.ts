import { expect, it } from "vitest";
import { inspectRule } from "./inspect-rule";

it("relie Esquive V3 au registre, à Tacle et au déplacement", async () => {
  const rules = await inspectRule("dodge", "season_3");
  expect(rules?.[0].code).toContain("modifyBlockResult");
  expect(rules?.[0].code).toContain("tackle");
  expect(rules?.some(r => r.file === "actions/move-handlers.ts" && r.code.includes("canSkillReroll"))).toBe(true);
});

it("isole la V3 et distingue une règle sans référence", async () => {
  expect(await inspectRule("dodge", "season_2")).toBeNull();
  expect(await inspectRule("../dodge", "season_3")).toBeNull();
  expect(await inspectRule("unknown-example", "season_3")).toEqual([]);
});
