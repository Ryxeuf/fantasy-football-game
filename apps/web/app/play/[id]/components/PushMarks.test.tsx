import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { PushInset } from "./PushMarks";

it("maps increasing x down the pitch and increasing y to the right", () => {
  const { getByRole } = render(
    <PushInset
      preview={{
        notes: [],
        arrows: [
          { from: { x: 7, y: 3 }, to: { x: 8, y: 3 }, kind: "push" },
          { from: { x: 8, y: 3 }, to: { x: 8, y: 4 }, kind: "choice" },
          { from: { x: 6, y: 3 }, to: { x: 7, y: 3 }, kind: "follow" },
        ],
      }}
    />,
  );
  const diagram = getByRole("img", { name: /Aperçu de la repousse/ });
  expect(
    Array.from(diagram.querySelectorAll("g[transform]"), (node) =>
      node.getAttribute("transform"),
    ),
  ).toEqual([
    "translate(35 75) rotate(90)",
    "translate(35 85) rotate(0)",
    "translate(35 65) rotate(90)",
  ]);
});
