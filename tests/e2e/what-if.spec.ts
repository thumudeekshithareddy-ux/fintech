import { expect, test } from "@playwright/test";

test.describe("Life-Event Simulator, Trade-off Sliders & Scenarios", () => {
  test("simulates life events and trade-off sliders, and saves/reopens/deletes scenarios", async ({
    page,
  }) => {
    await page.goto("/en/onboarding");
    await page.getByRole("checkbox").first().check();
    for (let i = 0; i < 6; i++) {
      await page.getByRole("button", { name: /Save & continue/i }).click();
    }
    await page.getByRole("button", { name: /See my plan summary/i }).click();

    await page.goto("/en/what-if");
    await expect(
      page.getByText("Life-Event Simulator & Trade-off Lab")
    ).toBeVisible();

    // Add Job Loss preset event
    await page.getByRole("button", { name: /Job Loss \(N months\)/i }).click();
    await expect(page.getByText(/This goal moves by/i).first()).toBeVisible();

    // Save scenario
    await page
      .getByPlaceholder(/Name this exploration/i)
      .fill("4-month job break test");
    await page.getByRole("button", { name: /Save scenario/i }).click();
    await expect(page.getByText("Scenario saved!")).toBeVisible();
    await expect(page.getByText("4-month job break test")).toBeVisible();

    // Reset and reopen scenario
    await page.getByRole("button", { name: /Reset exploration/i }).click();
    await page
      .getByRole("button", { name: /Reopen/i })
      .first()
      .click();
    await expect(page.getByLabel("Event title").first()).toHaveValue(
      "Temporary Job Loss"
    );

    // Delete scenario
    await page
      .getByRole("button", { name: /Delete/i })
      .first()
      .click();
    await expect(page.getByText("4-month job break test")).toHaveCount(0);
  });
});
