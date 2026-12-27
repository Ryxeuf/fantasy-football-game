import { describe, it, expect } from "vitest";
import { useState } from "react";
import { render, fireEvent, within } from "@testing-library/react";
import {
  placePlayerInSetup,
  computeLegalSetupPositions,
  type ExtendedGameState,
} from "@bb/game-engine";
import { FormationGrid } from "./FormationGrid";
import { ReserveStrip } from "./ReserveStrip";

function Fixture({ side }: { side: "A" | "B" }) {
  const [selected, pick] = useState<string | null>(null);
  const [state, setState] = useState({
    height: 15,
    preMatch: {
      phase: "setup",
      currentCoach: side,
      placedPlayers: [],
      legalSetupPositions: computeLegalSetupPositions(side, 15),
    },
    players: Array.from({ length: 11 }, (_, i) => ({
      id: String(i),
      name: "Coach " + i,
      number: i + 1,
      team: side,
      pos: { x: -1, y: -1 },
    })),
  } as unknown as ExtendedGameState);
  return (
    <>
      <ReserveStrip
        state={state}
        selectedFromReserve={selected}
        setSelectedFromReserve={pick}
        setupSubmitting={false}
        myTeamSide={side}
      />
      <FormationGrid
        state={state}
        selected={selected}
        pick={pick}
        place={(pos) => {
          const result = placePlayerInSetup(state, selected!, pos);
          expect(result.success).toBe(true);
          setState(result.state as ExtendedGameState);
          pick(null);
        }}
      />
    </>
  );
}

describe("Placement tactile", () => {
  it.each(["A", "B"] as const)("place les onze joueurs de %s", (side) => {
    const { container } = render(<Fixture side={side} />);
    const view = within(container);
    for (let i = 0; i < 11; i++) {
      fireEvent.click(view.getByText("#" + (i + 1) + " Coach " + i));
      const row = Math.floor(i / 6);
      fireEvent.click(
        view.getByLabelText(
          "Case " + (side === "A" ? 12 - row : 13 + row) + ", " + (4 + (i % 6)),
        ),
      );
    }
    expect(view.getAllByLabelText(/^Déplacer /)).toHaveLength(11);
  });
});

it("affiche les noms de poste français sur le banc", () => {
  const state = {
    preMatch: { phase: "setup", currentCoach: "A" },
    players: [{ id: "A1", name: "Rik", number: 1, position: "skaven_blitzer_skaven", team: "A", pos: { x: -1, y: -1 } }],
  } as unknown as ExtendedGameState;
  const {container} = render(<ReserveStrip state={state} myTeamSide="A" selectedFromReserve={null}
    setSelectedFromReserve={() => {}} setupSubmitting={false} />);
  expect(container.textContent).toContain("Blitzer Skaven");
  expect(container.textContent).not.toContain("skaven_blitzer_skaven");
});
