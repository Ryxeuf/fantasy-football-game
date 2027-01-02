import { expect, test } from "@playwright/test";

for (const language of ["fr", "en"]) {
  test("mobile kit, rotation and language · " + language, async ({ page }) => {
    await page.addInitScript(
      (lang) => localStorage.setItem("language", lang),
      language,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/teams");
    const trigger = page.getByRole("button", { name: "Menu", exact: true });
    await expect(async () => {
      if ((await trigger.getAttribute("aria-expanded")) !== "true")
        await trigger.click();
      await expect(trigger).toHaveAttribute("aria-expanded", "true", {
        timeout: 500,
      });
    }).toPass({ timeout: 10000 });
    const link = page.getByRole("link", {
      name: language === "en" ? "Offline kit" : "Kit hors ligne",
      exact: true,
    });
    await expect(link).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await link.click();
    await expect(page).toHaveURL(/\/offline-kit\/?$/);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.locator("h1")).toContainText(
      language === "en" ? "Offline kit" : "Kit hors ligne",
    );
    await page
      .locator("article details")
      .evaluateAll((nodes) =>
        nodes.forEach((node) => node.setAttribute("open", "")),
      );
    for (const [width, height] of [
      [844, 390],
      [320, 568],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });
}
