import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  cleanup,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import LiveClock from "./LiveClock";
import { apiRequest } from "../../../../lib/api-client";
vi.mock("../../../../lib/api-client", () => ({ apiRequest: vi.fn() }));
const api = vi.mocked(apiRequest);
const props = {
  pairingId: "pair",
  names: { home: "Orcs", away: "Elfes" },
  onTurn: vi.fn(),
};
const clock = {
  revision: 3,
  mode: "turn",
  duration: 60000,
  limit: 6,
  half: 2,
  turn: 4,
  first: "home",
  active: "away",
  startedAt: 1000,
  remaining: { home: 60000, away: 20000 },
  rerolls: { home: 1, away: 0 },
  corrections: [],
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("restaure le tour serveur et protège le passage de main contre un double clic", async () => {
  api.mockResolvedValue({ clock, now: 21000, editable: true });
  render(<LiveClock {...props} />);
  const button = await screen.findByText("Passer la main");
  expect(screen.getByText("0:00")).toBeTruthy();
  await waitFor(() => expect(props.onTurn).toHaveBeenCalledWith(2, 4, 6));
  expect(
    (
      screen.getByLabelText(
        "Utiliser une relance pour Elfes",
      ) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({
    action: "next",
    revision: 3,
  });
});
it("propose un démarrage sans minuterie", async () => {
  api.mockResolvedValue({ clock: null, now: 100, editable: true });
  render(<LiveClock {...props} />);
  fireEvent.change(await screen.findByLabelText("Horloge"), {
    target: { value: "off" },
  });
  fireEvent.click(screen.getByText("Démarrer"));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toMatchObject({
    action: "start",
    mode: "off",
    first: "home",
    revision: 0,
  });
});
