import { fireEvent, render, screen } from "@testing-library/react";
import { expect, vi, it } from "vitest";
import OfflineKit from "./OfflineKit";
import { prepareKit } from "../lib/offline-storage";

vi.mock("../contexts/LanguageContext", () => ({
  useDisplayLanguage: () => "en",
}));
vi.mock("../lib/offline-storage", () => ({
  prepareKit: vi.fn(),
  privateKey: () => "local-team",
  saveLocal: vi.fn(),
}));

it("reports failure in English and allows retry", async () => {
  vi.mocked(prepareKit).mockRejectedValueOnce(new Error("network"));
  render(<OfflineKit />);
  const button = screen.getByText("Download rules in French");
  fireEvent.click(button);
  expect(await screen.findByText(/Download failed/)).toBeTruthy();
  fireEvent.click(button);
  expect(await screen.findByText(/Available on this device/)).toBeTruthy();
});
it("keeps the local copy visible if removal fails", () => {
  localStorage.setItem("local-team", "1");
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw Error("blocked");
    });
  try {
    render(<OfflineKit team={{ id: "1", name: "Team", players: [] }} />);
    fireEvent.click(screen.getByText("Remove local copy"));
    expect(screen.getByText("Device storage unavailable.")).toBeTruthy();
    expect(screen.getByText("Refresh offline roster")).toBeTruthy();
  } finally {
    remove.mockRestore();
    localStorage.removeItem("local-team");
  }
});
