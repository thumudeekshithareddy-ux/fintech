import { expect, test } from "@playwright/test";

test.describe("FutureBuddy shell smoke tests", () => {
  test("redirects root to /en and switches between en, hi, te", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.getByText("FutureBuddy")).toBeVisible();
    await expect(
      page.getByText("Phase 1: Planning & Education Only")
    ).toBeVisible();
    await expect(page.getByText("₹15,00,000")).toBeVisible();

    await page.getByRole("button", { name: "हिन्दी" }).click();
    await expect(page).toHaveURL(/\/hi$/);
    await expect(page.getByText("₹15 लाख")).toBeVisible();

    await page.getByRole("button", { name: "తెలుగు" }).click();
    await expect(page).toHaveURL(/\/te$/);
    await expect(page.getByText("₹15 లక్షలు")).toBeVisible();
  });
});
