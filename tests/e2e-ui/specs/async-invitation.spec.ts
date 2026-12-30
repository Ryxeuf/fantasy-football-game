import { test, expect } from "../fixtures/two-players";
import { LobbyPage } from "../pages/LobbyPage";
import { WaitingRoomPage } from "../pages/WaitingRoomPage";
import { GameViewPage } from "../pages/GameViewPage";

test("Versus asynchrone : match complet et reprise sur deux navigateurs sans présence simultanée", async ({
  alice,
  bob,
}) => {
  test.setTimeout(360_000);
  const a = new LobbyPage(alice.page);
  await a.goto();
  await alice.page.getByTestId("play-versus").click();
  await alice.page
    .getByRole("button", { name: /^(Asynchrone|Async)$/ })
    .click();
  await alice.page.locator("#turn-hours").selectOption("24");
  await alice.page.getByLabel("Terrain du match", {exact:false}).selectOption("goat");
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
  await expect(aGame.root).toHaveAttribute("data-terrain","goat");
  await expect(aGame.root).toHaveAttribute("data-prematch-phase", "setup");
  const firstSide = await aGame.root.getAttribute("data-my-team-side");
  expect(["A", "B"]).toContain(firstSide);
  await expect(aGame.gameBoard.locator("canvas")).toBeVisible();
  await alice.page.goto("about:blank");

  await bob.page.goto(`/play/${id}`);
  const bGame = new GameViewPage(bob.page);
  await bGame.waitUntilLoaded();
  await expect(bGame.root).toHaveAttribute("data-terrain","goat");
  await expect(bGame.root).toHaveAttribute("data-prematch-phase", "setup");
  await expect(bGame.root).toHaveAttribute(
    "data-my-team-side",
    firstSide === "A" ? "B" : "A",
  );
  await expect(bGame.gameBoard.locator("canvas")).toBeVisible();
  const revisionBeforeRecovery = await bGame.root.getAttribute("data-revision");
  await bob.page.goto(`/play/${id}?terrain=simple`);
  await expect(bob.page.getByTestId("lite-pitch")).toHaveCount(1);
  await expect(bGame.root).toHaveAttribute(
    "data-revision",
    revisionBeforeRecovery!,
  );
  await expect(bGame.gameBoard.locator("canvas")).toHaveCount(0);
  await bob.page.reload();
  await bGame.waitUntilLoaded();
  await expect(bGame.root).toHaveAttribute("data-prematch-phase", "setup");

  const views = [aGame, bGame];
  for (const view of views) {
    await view.page.emulateMedia({ reducedMotion: "reduce" });
  }
  await alice.page.setViewportSize({ width: 390, height: 844 });
  // Chrome Android grants permission but requires persistent notifications.
  for (const view of views) {
    await view.page.addInitScript(() => {
      Object.defineProperty(window, "Notification", {
        configurable: true,
        value: class {
          static permission = "granted";
          constructor() {
            document.documentElement.dataset.notificationAttempt = "true";
            throw new TypeError("Illegal constructor");
          }
        },
      });
    });
  }
  let checkReceiver = false;
  let checkedHandoff = false;
  let current = bGame;
  let moved = false;
  const halves = new Set<string>();
  for (let step = 0; step < 65; step++) {
    const root = current.root;
    const rev = await root.getAttribute("data-revision");
    if (
      (await current.matchStatus()) === "ended" ||
      (await current.gamePhase()) === "ended"
    ) {
      for (const view of views) {
        await view.page.goto(`/play/${id}`);
        await expect(view.root).toHaveAttribute("data-match-status", "ended");
        await expect(view.root).toHaveAttribute("data-revision", rev!);
      }
      expect(halves.size).toBe(2);
      expect(checkedHandoff).toBe(true);
      expect(moved).toBe(true);
      return;
    }
    const coach = await root.getAttribute("data-coach");
    if (coach !== (await root.getAttribute("data-my-team-side"))) {
      const other = current === aGame ? bGame : aGame;
      await current.page.goto("about:blank");
      await other.page.goto(
        `/play/${id}${other === bGame && !checkReceiver ? "?terrain=simple" : ""}`,
      );
      await expect(other.root).toHaveAttribute("data-revision", rev!);
      await expect(other.root).toHaveAttribute("data-my-team-side", coach!);
      current = other;
    }
    const page = current.page;
    // Each coach has an independent cursor. Wait for this revision, then
    // acknowledge every result before attempting a board command.
    const replay = page.locator('[data-rolls-complete="' + rev + '"]');
    const journal = page
      .locator("dialog[open]")
      .filter({ hasText: "Journal ·" });
    for (;;) {
      await expect(replay.or(journal)).toBeVisible({ timeout: 15000 });
      if (await replay.isVisible()) break;
      const advance = journal.getByRole("button", {
        name: /Étape suivante|Retour au terrain/,
      });
      await advance.click({ timeout: 10000 });
    }
    await expect(replay).toBeVisible();
    const halftime = page.getByTestId("halftime-acknowledge");
    if (await halftime.isVisible()) await halftime.click();
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 15000 });
    const phase = await current.preMatchPhase();
    if (phase === "setup") {
      await click("Formation équilibrée");
      await click("Prêt !");
    } else if (phase === "kickoff-sequence") {
      const kick = await current.root.getAttribute("data-kick");
      await click(
        kick === "place-ball"
          ? "Viser le centre adverse"
          : kick === "kick-deviation"
            ? "Lancer la déviation"
            : "Lancer l’événement",
      );
    } else {
      if (checkReceiver) {
        await expect(current.root).toHaveAttribute("data-is-my-turn", "true");
        await expect(page.locator("html")).toHaveAttribute("data-notification-attempt", "true");
        await expect(current.gameBoard.locator("canvas")).toBeVisible();
        const times = current.root.locator("time[datetime]");
        await expect(times.first()).toBeVisible();
        const stamps = await times.evaluateAll(nodes =>
          nodes.map(node => Date.parse(node.getAttribute("datetime")!)),
        );
        expect(new Set(stamps).size).toBeGreaterThan(1);
        expect(stamps.every(t => t > Date.now() - 360_000)).toBe(true);
        checkedHandoff = true;
        checkReceiver = false;
      }
      halves.add((await current.root.getAttribute("data-half"))!);
      const submit = async (control: import("@playwright/test").Locator) => {
        const [response] = await Promise.all([
          page.waitForResponse(
            (r) =>
              r.request().method() === "POST" &&
              new URL(r.url()).pathname.endsWith("/match/" + id + "/move"),
            { timeout: 15000 },
          ),
          control.click({ timeout: 15000 }),
        ]);
        if (!response.ok()) throw new Error((await response.text()).slice(0, 300));
      };
      const mobilePlayers = page.locator(
        '[data-testid="coach-player"][data-can-move="true"]',
      );
      await expect(
        page.getByTestId("coach-end").or(mobilePlayers).first(),
      ).toBeVisible({ timeout: 15000 });
      if (!moved && (await mobilePlayers.count())) {
        await page
          .locator('[data-testid="coach-player"][data-can-move="true"]')
          .last()
          .click({ timeout: 15000 });
        await expect(page.getByTestId("action-MOVE")).toHaveCount(0);
        await page.getByTestId("pick-BLITZ").click();
        await page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/match/"+id+"/state") && r.ok(), {timeout:45000});
        await expect(page.getByRole("button",{name:"Déclarer le Blitz"})).toBeVisible();
        await page.getByTestId("change-action").click();
        await page.getByTestId("pick-MOVE").click();
        await page.getByTestId("change-action").click();
        await expect(current.root).toHaveAttribute("data-revision", rev!);
        await page.getByTestId("pick-MOVE").click();
        await page.getByTestId("action-MOVE").first().click({ timeout: 10000 });
        const route = page.getByTestId("route-planner");
        if (await route.isVisible()) {
          await expect(route).toContainText("1 pas");
          await route.getByRole("button", { name: "Comparer les trajets" }).click();
          await expect(route.getByText("Même trajet pour les deux modes.").or(
            route.getByRole("group", { name: "Comparer les trajets" })
          )).toBeVisible();
          await expect(current.root).toHaveAttribute("data-revision", rev!);
          await route.getByRole("button", { name: "Annuler" }).click();
          await expect(current.root).toHaveAttribute("data-revision", rev!);
          await page.getByTestId("action-MOVE").first().click();
          // Hold the request upstream of the server: the move must already be visible.
          const endpoint = "**/match/" + id + "/move";
          let release!: () => void;
          const gate = new Promise<void>(resolve => { release = resolve; });
          const intercept = async (request: import("@playwright/test").Route) => {
            if (request.request().method() === "POST") await gate;
            await request.continue();
          };
          await page.route(endpoint, intercept);
          const sent = page.waitForRequest(r => r.method() === "POST" &&
            new URL(r.url()).pathname.endsWith("/match/" + id + "/move"), {timeout: 10000});
          const completed = submit(route.getByRole("button", { name: "Confirmer le trajet" }));
          try {
            const piece = page.locator("[data-moving-player]").first();
            const { x, y } = (await sent).postDataJSON().move.to;
            await expect(piece).toHaveAttribute("data-moving-cell", x + "," + y);
            await expect(current.root).toHaveAttribute("data-revision", rev!);
          } finally {
            release();
            await completed;
            await page.unroute(endpoint, intercept);
          }
          await expect(page.locator("[data-moving-player]")).toHaveCount(0);
        } else {
          await submit(page.getByRole("button", { name: "Confirmer", exact: true }));
        }
        moved = true;
      } else {
        await submit(page.getByTestId("coach-end"));
      }
    }
    const endingKickoff = phase === "kickoff-sequence" && !checkedHandoff;
    await expect(current.root).not.toHaveAttribute("data-revision", rev!, {
      timeout: 15000,
    });
    if (endingKickoff && (await current.preMatchPhase()) !== "kickoff-sequence") {
      await expect(current.root).toHaveAttribute("data-is-my-turn", "false");
      await expect(page.getByText(/En attente de l.adversaire/).first()).toBeVisible();
      checkReceiver = true;
    }
  }
  throw new Error("Match non terminé");
});
