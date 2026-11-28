import { expect, test } from "@playwright/test";

test.describe("FutureBuddy dashboard & Plan Health Score", () => {
  test("renders goal cards, required vs actual saving, low/base/high chart, health score actions, and disclaimer", async ({
    page,
  }) => {
    await page.goto("/en/onboarding");
    await page.getByRole("checkbox").first().check();

    for (let i = 0; i < 6; i++) {
      await page.getByRole("button", { name: /Save & continue/i }).click();
    }
    await page.getByRole("button", { name: /See my plan summary/i }).click();
    await page.getByRole("link", { name: /Open Dashboard/i }).click();

    await expect(page).toHaveURL(/\/en\/dashboard$/);
    await expect(page.getByText("Your Money Plan Dashboard")).toBeVisible();
    await expect(page.getByText("Plan Health Score")).toBeVisible();
    await expect(
      page.getByText(/Do this to gain \+\d+ points/i).first()
    ).toBeVisible();
    await expect(
      page.getByText("Monthly Saving: Required vs. Actual")
    ).toBeVisible();
    await expect(page.getByText("Your Goals & Progress")).toBeVisible();
    await expect(
      page.getByText("Low / Base / High Projection Path")
    ).toBeVisible();
    await expect(
      page.getByText("Projections are estimates, not guaranteed returns.")
    ).toBeVisible();

    await page
      .getByRole("button", { name: /Save this month's snapshot/i })
      .click();
    await expect(page.getByText("Monthly snapshot saved!")).toBeVisible();
  });
});
