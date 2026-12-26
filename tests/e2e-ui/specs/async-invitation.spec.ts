import { test, expect } from "../fixtures/two-players";
import { LobbyPage } from "../pages/LobbyPage";
import { WaitingRoomPage } from "../pages/WaitingRoomPage";
import { GameViewPage } from "../pages/GameViewPage";

test("Versus asynchrone : invitation et reprise sur deux navigateurs sans présence simultanée", async ({ alice, bob }) => {
  test.setTimeout(120_000);
  const a = new LobbyPage(alice.page);
  await a.goto();
  await alice.page.getByTestId("play-versus").click();
  await alice.page.getByRole("button", { name: /^(Asynchrone|Async)$/ }).click();
  await alice.page.locator("#turn-hours").selectOption("24");
  const id = await a.createMatch();
  await alice.page.goto("about:blank");

  const b = new LobbyPage(bob.page);
  await bob.page.goto(`/play?join=${encodeURIComponent(id)}`);
  await b.joinMatch(id);
  const bWaiting = new WaitingRoomPage(bob.page);
  await bWaiting.waitUntilVisible();
  await bWaiting.accept();
  await expect(bWaiting.acceptButton).toBeHidden();
  await bob.page.goto("about:blank");

  await alice.page.goto(`/waiting/${id}`);
  const aWaiting = new WaitingRoomPage(alice.page);
  await aWaiting.accept();
  await alice.page.waitForURL(`**/play/${id}`);
  const aGame = new GameViewPage(alice.page);
  await aGame.waitUntilLoaded();
  await expect(aGame.root).toHaveAttribute("data-prematch-phase", "setup");
  const firstSide = await aGame.root.getAttribute("data-my-team-side");
  expect(["A", "B"]).toContain(firstSide);
  await expect(aGame.gameBoard.locator("canvas")).toBeVisible();
  await alice.page.goto("about:blank");

  await bob.page.goto(`/play/${id}`);
  const bGame = new GameViewPage(bob.page);
  await bGame.waitUntilLoaded();
  await expect(bGame.root).toHaveAttribute("data-prematch-phase", "setup");
  await expect(bGame.root).toHaveAttribute("data-my-team-side", firstSide === "A" ? "B" : "A");
  await expect(bGame.gameBoard.locator("canvas")).toBeVisible();
  await bob.page.reload();
  await bGame.waitUntilLoaded();
  await expect(bGame.root).toHaveAttribute("data-prematch-phase", "setup");
});
