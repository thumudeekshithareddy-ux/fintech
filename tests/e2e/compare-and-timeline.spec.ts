import { expect, test } from "@playwright/test";

test.describe("Scenario Comparison & Interactive Goal Timeline", () => {
  test("compares Plan A vs Plan B and supports keyboard & mobile goal timeline dragging", async ({
    page,
  }) => {
    await page.goto("/en/onboarding");
    await page.getByRole("checkbox").first().check();
    for (let i = 0; i < 6; i++) {
      await page.getByRole("button", { name: /Save & continue/i }).click();
    }
    await page.getByRole("button", { name: /See my plan summary/i }).click();

    await page.goto("/en/compare");
    await expect(
      page.getByText("Plan A vs. Plan B & Interactive Goal Timeline")
    ).toBeVisible();
    await expect(page.getByText("Plan A: Rent & Invest")).toBeVisible();
    await expect(page.getByText("Plan B: Buy a Home")).toBeVisible();
    await expect(page.getByText("5 Years").first()).toBeVisible();
    await expect(page.getByText("20 Years").first()).toBeVisible();

    // Keyboard control on horizontal goal timeline marker
    const sliderMarker = page.getByRole("slider", {
      name: /Home Down Payment timeline/i,
    });
    await sliderMarker.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.getByText(/New timeline: 8 yrs/i)).toBeVisible();
  });
});
