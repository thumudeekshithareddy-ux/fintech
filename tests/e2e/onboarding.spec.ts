import { expect, test } from "@playwright/test";

test.describe("Multi-step onboarding flow", () => {
  test("enforces consent gate, tooltips, save-and-resume, and generates plan summary", async ({
    page,
  }) => {
    await page.goto("/en/onboarding");

    // 1. Consent gate blocks advancing without checkbox
    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    // Verify no draft was stored before consent
    const preConsentStorage = await page.evaluate(() =>
      window.localStorage.getItem("futurebuddy:onboarding:v1")
    );
    expect(preConsentStorage).toBeNull();

    // Accept consent and advance to Income step
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(
      page.getByText("Tell us a little about what comes in each month")
    ).toBeVisible();

    // Toggle "Why we ask this" tooltip
    await page
      .getByRole("button", { name: /Why we ask this/i })
      .first()
      .click();
    await expect(page.getByRole("note")).toBeVisible();

    // Save & resume across page reload
    await page.getByRole("button", { name: /Save & resume later/i }).click();
    await page.reload();
    await expect(
      page.getByText(/Welcome back! We restored your saved progress./i)
    ).toBeVisible();

    // Step through Expenses -> Debts -> Savings -> Goals -> Risk -> Plan Summary
    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(
      page.getByText("What goes out in a typical month?")
    ).toBeVisible();

    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(
      page.getByText("Do you have any ongoing loans or EMIs?")
    ).toBeVisible();

    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(
      page.getByText("What safety net and savings do you already have?")
    ).toBeVisible();

    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(page.getByText("What are you planning toward?")).toBeVisible();

    await page.getByRole("button", { name: /Save & continue/i }).click();
    await expect(
      page.getByText("Six quick questions on how you feel about ups and downs")
    ).toBeVisible();

    await page.getByRole("button", { name: /See my plan summary/i }).click();

    await expect(
      page.getByText("Here is your personalized Phase 1 money plan")
    ).toBeVisible();
    await expect(page.getByText("Financial Health Score")).toBeVisible();
    await expect(page.getByText("Transparent Assumptions Used")).toBeVisible();
  });
});
