import { ReserveStrip } from "./ReserveStrip";
import { replaceStarter } from "../utils/replace-starter";
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, within } from "@testing-library/react";
import {
  computeLegalSetupPositions,
  setup,
  applyMove,
  getLegalMoves,
  makeRNG,
  type Move,
  type ExtendedGameState,
} from "@bb/game-engine";
import { ActionPickerPopup, PushChoicePopup } from "@bb/ui";
import { PlayerActivationBar } from "./PlayerActivationBar";
import { formation, CoachControls } from "./CoachControls";

function fixture(side: "A" | "B", count: number) {
  return {
    height: 15,
    width: 26,
    currentPlayer: side,
    preMatch: {
      phase: "setup",
      currentCoach: side,
      placedPlayers: [],
      legalSetupPositions: computeLegalSetupPositions(side, 15),
    },
    players: Array.from({ length: count }, (_, i) => ({
      id: String(i),
      team: side,
      number: i + 1,
      name: "Coach " + i,
      position: "Lineman",
      pos: { x: -1, y: -1 },
      state: "active",
      pm: 6,
    })),
  } as unknown as ExtendedGameState;
}
describe("Commandes du coach", () => {
  for (const side of ["A", "B"] as const)
    for (const count of [2, 8, 11, 13]) {
      it("place " + side + " avec " + count + " joueurs disponibles", () => {
        const state = fixture(side, count);
        expect(formation(state, side === "A" ? "B" : "A", false)).toBeNull();
        for (const deep of [false, true]) {
          const draft = formation(state, side, deep)!;
          const field = draft.players.filter((p) => p.pos.x >= 0);
          expect(field).toHaveLength(Math.min(11, count));
          expect(
            field.filter((p) => p.pos.x === (side === "A" ? 12 : 13)),
          ).toHaveLength(Math.min(3, count));
          expect(new Set(field.map((p) => JSON.stringify(p.pos))).size).toBe(
            field.length,
          );
          expect(state.players.every((p) => p.pos.x === -1)).toBe(true);
        }
      });
    }
  it("annule une passe puis confirme exactement le coup sélectionné", () => {
    const state = formation(fixture("A", 11), "A", false)!;
    state.selectedPlayerId = "0";
    const play = vi.fn();
    const pass = { type: "PASS" as const, playerId: "0", targetId: "1" };
    const screen = render(
      <CoachControls
        state={state}
        moves={[pass]}
        play={play}
        select={vi.fn()}
        busy={false}
      />,
    );
    fireEvent.click(screen.getByTestId("action-PASS"));
    fireEvent.click(screen.getByText("Annuler"));
    expect(play).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("action-PASS"));
    fireEvent.click(screen.getByText("Confirmer"));
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(pass);
  });
});

it("confirme le dernier pas du porteur et marque un touchdown dans le moteur", () => {
  const state = setup() as ExtendedGameState;
  const carrier = state.players[0];
  carrier.pos = { x: 24, y: 7 };
  carrier.hasBall = true;
  state.ball = undefined;
  state.selectedPlayerId = carrier.id;
  const play = vi.fn(async (move: Move) => {
    const next = applyMove(state, move, makeRNG("04b-touchdown"));
    expect(next.score.teamA).toBe(1);
  });
  const view = render(
    <CoachControls
      state={state}
      moves={getLegalMoves(state)}
      play={play}
      select={vi.fn()}
      busy={false}
    />,
  );
  fireEvent.click(view.getByText("Déplacement · 26, 8"));
  fireEvent.click(view.getByText("Confirmer"));
  expect(play).toHaveBeenCalledTimes(1);
  return play.mock.results[0].value;
});

it.each(["BLOCK", "BLITZ", "PASS", "HANDOFF", "MOVE"] as const)(
  "propose et transmet %s depuis la liste du moteur",
  async (type) => {
    const state = setup() as ExtendedGameState;
    const player = state.players[0];
    state.selectedPlayerId = player.id;
    state.players[2].pos = { x: type === "BLITZ" ? 13 : 12, y: 7 };
    if (type === "BLOCK") player.skills = ["brawler"];
    player.hasBall = type === "PASS" || type === "HANDOFF";
    state.ball = player.hasBall ? undefined : { x: 11, y: 8 };
    const moves = getLegalMoves(state);
    const play = vi.fn(async (move: Move) => {
      applyMove(state, move, makeRNG("04b-" + type));
    });
    const { container } = render(
      <CoachControls
        state={state}
        moves={moves}
        play={play}
        select={vi.fn()}
        showBlockPreview
        busy={false}
      />,
    );
    const view = within(container);
    if (type === "MOVE") {
      fireEvent.click(view.getByText("Déplacement · 12, 9"));
      expect(view.getByText(/Ramassage.*Esquive/)).toBeTruthy();
    } else fireEvent.click(view.getAllByTestId("action-" + type)[0]);
    if (type === "BLOCK" || type === "BLITZ") {
      expect(view.getByText("Cible seule au sol")).toBeTruthy();
      if (type === "BLOCK") expect(view.getByText(/Avec Bagarreur/)).toBeTruthy();
      const diagram = view.getByRole("img", { name: /Placement au contact/ });
      expect(within(diagram).getByText("C").parentElement?.parentElement?.getAttribute("transform")).toBe(type === "BLITZ" ? "translate(70 130)" : "translate(70 120)");
      expect(play).not.toHaveBeenCalled();
    }
    fireEvent.click(view.getByText("Confirmer"));
    expect(play).toHaveBeenCalledTimes(1);
    expect(moves).toContain(play.mock.calls[0][0]);
    await play.mock.results[0].value;
  },
);

it("déclare le mouvement de l’Ogre avant le choix de case", () => {
  const state = setup() as ExtendedGameState;
  const player = state.players[0];
  player.skills = ["bone-head"];
  state.selectedPlayerId = player.id;
  const play = vi.fn();
  const view = render(<CoachControls state={state} moves={getLegalMoves(state)}
    select={vi.fn()} play={play} busy={false} />);
  const panel = within(view.container);
  expect(panel.queryByTestId("action-MOVE")).toBeNull();
  fireEvent.click(panel.getByText(/Cerveau lent/));
  expect(play).toHaveBeenCalledWith({ type: "DECLARE_MOVE", playerId: player.id });
});

it("masque les PM et la fin d’activation après la fermeture du mouvement", () => {
  const state = setup() as ExtendedGameState;
  const player = state.players[0];
  state.selectedPlayerId = player.id;
  state.playerActions = { [player.id]: "MOVE" };
  player.pm = 0;
  player.gfiUsed = 2;
  const view = render(<>
    <CoachControls state={state} moves={getLegalMoves(state)}
      select={vi.fn()} play={vi.fn()} busy={false} />
    <PlayerActivationBar state={state} isActiveMatch submitMove={vi.fn()}
      setState={vi.fn()} setIsMyTurn={vi.fn()} createRNG={vi.fn()} />
  </>);
  expect(view.container.textContent).not.toMatch(/PM|Terminer|Fin d.activation/);
});

it("oriente la poussée sur le terrain vertical sans inverser la commande", () => {
  const onChoose = vi.fn();
  const view = render(<PushChoicePopup attackerName="Ogre" targetName="Skaven"
    availableDirections={[{x: -1, y: 0}, {x: 0, y: 1}, {x: 1, y: -1}]}
    onChoose={onChoose} onClose={vi.fn()} />);
  const panel = within(view.container);
  fireEvent.click(panel.getByText("↑"));
  fireEvent.click(panel.getByText("→"));
  fireEvent.click(panel.getByText("↙"));
  expect(onChoose.mock.calls).toEqual([[{x:-1,y:0}], [{x:0,y:1}], [{x:1,y:-1}]]);
});

it.each([false, true])("Mouvement relève le joueur et facture le bon coût (Rétablissement %s)", free => {
  const state = setup() as ExtendedGameState;
  const player = state.players[0];
  Object.assign(player, { stunned: true, state: "active", skills: free ? ["jump-up"] : [], pm: 6 });
  state.selectedPlayerId = player.id;
  const play = vi.fn();
  const view = render(<CoachControls state={state} moves={getLegalMoves(state)}
    select={vi.fn()} play={play} busy={false} />);
  fireEvent.click(within(view.container).getByTestId("action-STAND_UP"));
  expect(play).toHaveBeenCalledWith({type: "STAND_UP", playerId: player.id});
  const next = applyMove(state, play.mock.calls[0][0], makeRNG("up"));
  expect(next.players[0]).toMatchObject({stunned: false, pm: free ? 6 : 3});
  expect(getLegalMoves(next).some(m => m.type === "MOVE" && m.playerId === player.id)).toBe(true);
});

it("choisit puis change d’action avant le premier jet de Cerveau lent", () => {
  const onPick = vi.fn(), onChange = vi.fn(), onStart = vi.fn();
  const props = { playerName: "Ogre", onPick, onChange, onStart, onClose: vi.fn(), startLabel: "Lancer Cerveau lent" };
  const menu = <ActionPickerPopup {...props} available={["MOVE", "BLOCK"]} />;
  const view = render(menu);
  const panel = within(view.container);
  fireEvent.click(panel.getByTestId("pick-MOVE"));
  view.rerender(<ActionPickerPopup {...props} current="MOVE" available={["MOVE", "BLOCK"]} />);
  fireEvent.click(panel.getByTestId("change-action"));
  expect(onChange).toHaveBeenCalledOnce();
  view.rerender(menu);
  fireEvent.click(panel.getByTestId("pick-BLOCK"));
  expect(onPick.mock.calls).toEqual([["MOVE"], ["BLOCK"]]);
  expect(onStart).not.toHaveBeenCalled();
});

for (const side of ["A", "B"] as const) {
  it("keeps a reserve in the starting eleven after changing formation " + side, () => {
    const initial = formation(fixture(side, 13), side, false)!;
    const swapped = replaceStarter(initial, side, "12", "0")!;
    expect(swapped.players[12].pos).toEqual(initial.players[0].pos);
    expect(swapped.players[0].pos.x).toBe(-1);
    expect(initial.players[12].pos.x).toBe(-1);
    expect(new Set(swapped.preMatch.placedPlayers).size).toBe(11);
    const deep = formation(swapped, side, true)!;
    expect(deep.preMatch.placedPlayers).toContain("12");
    expect(deep.preMatch.placedPlayers).not.toContain("0");
    expect(replaceStarter(swapped, side, "0", "12")!.players[0].pos)
      .toEqual(initial.players[0].pos);
  });
}
it("rejects a KO, an opponent, a starter and the wrong coach", () => {
  const state = formation(fixture("A", 13), "A", false)!;
  state.players[11].state = "knocked_out";
  state.players[12].team = "B";
  for (const id of ["11", "12", "1"]) {
    expect(replaceStarter(state, "A", id, "0")).toBeNull();
  }
  expect(replaceStarter(state, "B", "12", "0")).toBeNull();
});

it("offers the selected reserve a starter slot and locks it while saving", () => {
  const state = formation(fixture("A", 12), "A", false)!;
  const onReplace = vi.fn();
  const props = {
    state, myTeamSide: "A" as const, selectedFromReserve: "11",
    setSelectedFromReserve: vi.fn(), onReplace,
  };
  const view = render(<ReserveStrip {...props} setupSubmitting={false} />);
  const button = () => within(view.container).getByRole("button", { name: "Sortir #1 Coach 0" });
  fireEvent.click(button());
  expect(onReplace).toHaveBeenCalledWith("11", "0");
  view.rerender(<ReserveStrip {...props} setupSubmitting />);
  fireEvent.click(button());
  expect(onReplace).toHaveBeenCalledTimes(1);
  view.unmount();
});

it("keeps an active captain even outside the first eleven", () => {
  const state = fixture("A", 13);
  state.players[12].isCaptain = true;
  const draft = formation(state, "A", true)!;
  expect(draft.preMatch.placedPlayers).toContain("12");
  expect(replaceStarter(draft, "A", "11", "12")).toBeNull();
  state.players[12].state = "knocked_out";
  expect(formation(state, "A", true)!.preMatch.placedPlayers).not.toContain("12");
});
