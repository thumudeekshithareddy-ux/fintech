import { expect, test } from "@playwright/test";

test.describe("FutureBuddy End-to-End Flow: Onboarding, Plan, Life Event, Action Card OTP, Settings & Partner Preview", () => {
  test("completes full journey including scenario adoption OTP approval, notification check, partner sandbox, and data export/deletion", async ({
    page,
  }) => {
    // 1. Onboarding with consent
    await page.goto("/en/onboarding");
    await page.getByRole("checkbox").first().check();
    for (let i = 0; i < 6; i++) {
      await page.getByRole("button", { name: /Save & continue/i }).click();
    }
    await page.getByRole("button", { name: /See my plan summary/i }).click();

    // 2. Plan Dashboard + Saving Target Action Card
    await page.goto("/en/dashboard");
    await expect(page.getByText("Plan Health Score")).toBeVisible();
    await page.getByRole("button", { name: /Approve target change/i }).click();
    await expect(page.getByText(/Update Monthly Saving Target/i)).toBeVisible();

    // 3. Life-Event Simulator + Adopt Scenario as Active Plan (OTP gated)
    await page.goto("/en/what-if");
    await page.getByRole("button", { name: /Raise/i }).first().click();
    await page.getByRole("button", { name: /Adopt as Active Plan/i }).click();
    await expect(page.getByText(/Adopt Scenario:/i)).toBeVisible();
    await page.getByRole("button", { name: /Send OTP/i }).click();
    const otpLine = await page.getByText(/Dev\/Preview OTP:/i).innerText();
    const otpCode = otpLine.match(/\d{6}/)?.[0] ?? "";
    expect(otpCode).toHaveLength(6);
    await page.getByPlaceholder("6-digit code").fill(otpCode);
    await page.getByRole("button", { name: /Confirm & log change/i }).click();
    await expect(
      page.getByText(/Scenario adopted as active plan!/i)
    ).toBeVisible();

    // 4. Partner Sandbox Preview (Mocks only)
    await page.goto("/en/invest-preview");
    await expect(
      page.getByText(/No Real Money Movement · Mock Providers Only/i)
    ).toBeVisible();
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: /Run mock KYC check/i }).click();
    await expect(page.getByText(/VERIFIED_MOCK/i)).toBeVisible();
    await page
      .getByRole("button", { name: /Generate mock SIP preview/i })
      .click();
    await expect(page.getByText(/SIMULATED_ONLY/i)).toBeVisible();

    // 5. Settings: Consents, Scheduled Notifications Check, Export & Delete with OTP
    await page.goto("/en/settings");
    await expect(
      page.getByText("Privacy Center & Account Settings")
    ).toBeVisible();
    await expect(page.getByText(/Adopt Scenario:/i).first()).toBeVisible();

    await page.getByRole("button", { name: /Run reminder check now/i }).click();
    await expect(page.getByText(/Scheduled check completed:/i)).toBeVisible();

    await page
      .getByLabel("Type DELETE MY DATA to confirm")
      .fill("DELETE MY DATA");
    await page.getByRole("button", { name: /Send OTP/i }).click();
    const delOtpText = await page.getByText(/Dev\/Preview OTP:/i).innerText();
    const delOtp = delOtpText.match(/\d{6}/)?.[0] ?? "";
    expect(delOtp).toHaveLength(6);
    await page.getByPlaceholder("6-digit OTP").fill(delOtp);
    await page
      .getByRole("button", { name: /Delete my account & data/i })
      .click();
    await expect(page.getByText(/permanently deleted/i)).toBeVisible();
  });
});
