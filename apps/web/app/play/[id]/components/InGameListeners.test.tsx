import { expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { SoundToggleButton } from "./InGameListeners";

it("pauses music when hidden and never resumes it automatically", () => {
  const view = render(<SoundToggleButton />);
  const audio = view.container.querySelector("audio")!;
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const pause = vi.spyOn(audio, "pause").mockImplementation(() => {});
  const play = vi.spyOn(audio, "play").mockResolvedValue(undefined);
  Object.defineProperty(audio, "paused", { configurable: true, value: false });
  try {
    fireEvent(document, new Event("visibilitychange"));
    expect(pause).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    expect(play).not.toHaveBeenCalled();
    view.rerender(<SoundToggleButton musicEnabled={false} />);
    expect(view.queryByLabelText("Jouer la musique")).toBeNull();
    expect(pause).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    vi.restoreAllMocks();
  }
});
