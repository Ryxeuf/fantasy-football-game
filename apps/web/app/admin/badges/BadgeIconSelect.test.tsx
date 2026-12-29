// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BadgeIconSelect, { BADGE_ICON_GROUPS } from "./BadgeIconSelect";

afterEach(cleanup);

function Editor({ initial }: { initial: string }) {
  const [icon, setIcon] = useState(initial);
  return <><BadgeIconSelect value={icon} onChange={setIcon}/><output data-testid="preview">{icon}</output></>;
}

describe("BadgeIconSelect", () => {
  it("offers grouped unique options compatible with the existing server schema", () => {
    const icons = BADGE_ICON_GROUPS.flatMap<string>(group => group.icons.map(([icon]) => icon));
    expect(new Set(icons).size).toBe(icons.length);
    expect(icons.length).toBeGreaterThanOrEqual(40);
    expect(icons.every(icon => icon.length > 0 && icon.length <= 16)).toBe(true);
    render(<Editor initial="🏅"/>);
    const select = screen.getByRole("combobox", { name: "Icône du badge" }) as HTMLSelectElement;
    expect(select.value).toBe("🏅");
    expect(select.querySelector('optgroup[label="Communauté et soutien"]')).toBeTruthy();
    fireEvent.change(select, { target: { value: "☕" } });
    expect(screen.getByTestId("preview").textContent).toBe("☕");
  });
  it("preserves a legacy icon outside the catalogue and lets it be replaced", () => {
    render(<Editor initial="NA"/>);
    const input = screen.getByRole("textbox", { name: "Emoji ou texte personnalisé" }) as HTMLInputElement;
    expect(input.value).toBe("NA");
    fireEvent.change(input, { target: { value: "✨" } });
    expect(screen.getByTestId("preview").textContent).toBe("✨");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "👑" } });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByTestId("preview").textContent).toBe("👑");
  });
  it("offers an explicit custom choice and disables interactions during saves", () => {
    const onChange = vi.fn();
    const { rerender } = render(<BadgeIconSelect value="🏅" onChange={onChange}/>);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "__custom__" } });
    expect(onChange).toHaveBeenCalledWith("");
    rerender(<BadgeIconSelect value="" onChange={onChange} disabled/>);
    expect((screen.getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.required).toBe(true);
    expect(input.maxLength).toBe(16);
  });
});
