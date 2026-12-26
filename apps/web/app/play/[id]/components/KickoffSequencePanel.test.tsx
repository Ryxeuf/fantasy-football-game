import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { ExtendedGameState } from "@bb/game-engine";
import { KickoffSequencePanel } from "./KickoffSequencePanel";

afterEach(cleanup);
const state = (kickoffStep: string) => ({
  preMatch: { kickoffStep, kickingTeam: "A", receivingTeam: "B" },
  teamNames: { teamA: "Alpha", teamB: "Beta" },
}) as ExtendedGameState;
const props = { onCalculateDeviation: vi.fn(), onResolveKickoffEvent: vi.fn() };
describe("coup d’envoi", () => {
  it("indique la zone de placement au coach qui engage et fait patienter l’autre", () => {
    const { rerender } = render(<KickoffSequencePanel {...props} state={state("place-ball")} myTeamSide="A" />);
    expect(screen.getByText(/Touchez une case éclairée/)).toBeInTheDocument();
    rerender(<KickoffSequencePanel {...props} state={state("place-ball")} myTeamSide="B" />);
    expect(screen.getByText(/Alpha doit placer/)).toBeInTheDocument();
  });
  it("limite le lancement au coach responsable et désactive la commande en cours", () => {
    const { rerender } = render(<KickoffSequencePanel {...props} state={state("kickoff-event")} myTeamSide="B" />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<KickoffSequencePanel {...props} state={state("kickoff-event")} myTeamSide="A" busy />);
    expect(screen.getByRole("button")).toBeDisabled();
    rerender(<KickoffSequencePanel {...props} state={state("kickoff-event")} myTeamSide="A" />);
    fireEvent.click(screen.getByRole("button"));
    expect(props.onResolveKickoffEvent).toHaveBeenCalledTimes(1);
  });
});
