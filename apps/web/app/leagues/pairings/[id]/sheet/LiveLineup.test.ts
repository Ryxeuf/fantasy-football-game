import { expect, it } from "vitest";
import { playerStates } from "./LiveLineup";

it("reconstruit les états depuis le journal, y compris après annulation", () => {
  const ko = {kind: "ko", actorPlayerId: "a", targetPlayerId: null, injurySeverity: null} as const;
  const recovery = {...ko, kind: "ko_return"} as const;
  expect(playerStates([ko, recovery]).has("a")).toBe(false);
  expect(playerStates([ko]).get("a")).toBe("KO");
  expect(playerStates([{...ko, kind:"expulsion"}, recovery]).get("a")).toBe("Expulsé");
  expect(playerStates([{...ko, kind:"casualty", targetPlayerId:"b", injurySeverity:"mng"}]).get("b")).toBe("Blessé");
});
