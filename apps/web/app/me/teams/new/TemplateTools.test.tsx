import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import TemplateTools from "./TemplateTools";

const data = {
  roster: "orc",
  format: "bb11",
  ruleset: "season_3",
  counts: { line: 11 },
  rerolls: 2,
  assistants: 0,
  cheerleaders: 0,
  dedicatedFans: 1,
  apothecary: false,
};
const props = {
  data,
  advanced: true,
  en: false,
  positions: [{ slug: "line", displayName: "Trois-quarts", min: 0, max: 16 }],
  limits: {
    maxPlayers: 16,
    maxRerolls: 8,
    maxAssistants: 6,
    maxCheerleaders: 12,
    maxDedicatedFans: 6,
    apothecaryAllowed: true,
  },
};
async function upload() {
  const json = JSON.stringify({
    ...data,
    version: 1,
    counts: { line: 10 },
    leagueId: "private",
    cupId: "private",
  });
  fireEvent.change(screen.getByLabelText("Importer un JSON"), {
    target: { files: [{ size: json.length, text: async () => json }] },
  });
  return screen.findByText(/Remplacer les postes/);
}
it("previews changes and only applies whitelisted fields after confirmation", async () => {
  const apply = vi.fn();
  render(<TemplateTools {...props} apply={apply} conflict={() => undefined} />);
  const button = await upload();
  expect(screen.getByText(/11 → 10/)).toBeTruthy();
  expect(screen.getByText(/leagueId, cupId/)).toBeTruthy();
  expect(screen.queryByText(/private/)).toBeNull();
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(apply).toHaveBeenCalledWith({ ...data, counts: { line: 10 } });
});
it("rechecks the current selection before applying and allows cancellation", async () => {
  const apply = vi.fn();
  const view = render(
    <TemplateTools {...props} apply={apply} conflict={() => undefined} />,
  );
  const button = await upload();
  view.rerender(
    <TemplateTools {...props} apply={apply} conflict={() => "advancements"} />,
  );
  fireEvent.click(button);
  expect(screen.getByText(/Retire d’abord/)).toBeTruthy();
  fireEvent.click(screen.getByText("Annuler"));
  expect(screen.queryByText(/Remplacer les postes/)).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it("round-trips an advanced lineup into simple mode", async () => {
  const files = await import("../../../lib/coach-files");
  const download = vi
    .spyOn(files, "downloadCoachFile")
    .mockImplementation(() => {});
  try {
    const apply = vi.fn();
    const view = render(
      <TemplateTools {...props} apply={apply} conflict={() => undefined} />,
    );
    fireEvent.click(screen.getByText("Télécharger le JSON"));
    const [file] = download.mock.calls[0];
    const json = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
    view.rerender(
      <TemplateTools
        {...props}
        advanced={false}
        data={{ ...data, rerolls: 0 }}
        apply={apply}
        conflict={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText("Importer un JSON"), {
      target: { files: [{ size: file.size, text: async () => json }] },
    });
    fireEvent.click(await screen.findByText(/Remplacer les postes/));
    expect(apply).toHaveBeenCalledWith(data);
  } finally {
    download.mockRestore();
  }
});

it.each(["AbortError", "NotAllowedError", "success"])(
  "handles native share %s",
  async (outcome) => {
    const files = await import("../../../lib/coach-files");
    const download = vi
      .spyOn(files, "downloadCoachFile")
      .mockImplementation(() => {});
    const share = vi.fn(async () => {
      if (outcome !== "success") throw new DOMException("share", outcome);
    });
    vi.stubGlobal("navigator", { canShare: () => true, share });
    try {
      render(
        <TemplateTools
          {...props}
          en
          apply={vi.fn()}
          conflict={() => undefined}
        />,
      );
      await act(async () => {
        fireEvent.click(screen.getByText("Share or download"));
      });
      expect(share).toHaveBeenCalledOnce();
      expect(download).toHaveBeenCalledTimes(
        outcome === "NotAllowedError" ? 1 : 0,
      );
      if (outcome === "NotAllowedError")
        expect(screen.getByText(/Sharing unavailable/)).toBeTruthy();
    } finally {
      download.mockRestore();
      vi.unstubAllGlobals();
    }
  },
);
