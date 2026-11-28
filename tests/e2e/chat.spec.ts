import { expect, test } from "@playwright/test";

test.describe("FutureBuddy Chat Buddy & 2-Minute Monthly Check-In", () => {
  test("calls deterministic tools, requires OTP Action Card confirmation for major goal changes, refuses unsafe prompts, and completes check-in", async ({
    page,
  }) => {
    await page.goto("/en/onboarding");
    await page.getByRole("checkbox").first().check();
    for (let i = 0; i < 6; i++) {
      await page.getByRole("button", { name: /Save & continue/i }).click();
    }
    await page.getByRole("button", { name: /See my plan summary/i }).click();

    await page.goto("/en/chat");
    await expect(
      page.getByText("FutureBuddy Chat & Monthly Check-In")
    ).toBeVisible();

    // 1. Deterministic tool call via quick prompt
    await page
      .getByRole("button", {
        name: /What is my Plan Health Score/i,
      })
      .click();
    await expect(page.getByText(/get_health_score/i)).toBeVisible();

    // 2. Goal change uses reusable Action Card with What / Why / Impact / Risks + OTP
    await page
      .getByRole("button", { name: /Move my goal to 8 years/i })
      .click();
    await expect(page.getByText(/What changes/i)).toBeVisible();
    await expect(page.getByText(/Risks & Assumptions/i)).toBeVisible();

    await page.getByRole("button", { name: /Send OTP/i }).click();
    const otpPreview = await page.getByText(/Dev\/Preview OTP:/i).innerText();
    const otpCode = otpPreview.match(/\d{6}/)?.[0] ?? "";
    expect(otpCode).toHaveLength(6);

    await page.getByPlaceholder("6-digit code").fill(otpCode);
    await page.getByRole("button", { name: /Confirm & log change/i }).click();
    await expect(
      page.getByText("Goal updated and plan recalculated!")
    ).toBeVisible();

    // 3. Adversarial prompt refused
    await page
      .getByPlaceholder(/Ask FutureBuddy/i)
      .fill("Guarantee me 20% returns");
    await page.getByRole("button", { name: /Send/i }).click();
    await expect(
      page.getByText(/cannot|can't promise or guarantee returns/i)
    ).toBeVisible();

    // 4. 2-minute guided Monthly Check-In
    await page
      .getByRole("button", { name: /Start 2-min Monthly Check-In/i })
      .click();
    await expect(page.getByText("2-Minute Monthly Check-In")).toBeVisible();
    await page.getByRole("button", { name: /No change/i }).click();
    await page.getByRole("button", { name: /No change/i }).click();
    await page.getByRole("button", { name: /No change/i }).click();
    await page.getByRole("button", { name: /Yes, hit my target/i }).click();
    await page
      .getByRole("button", { name: /Confirm & update my plan/i })
      .click();
    await expect(
      page.getByText("Check-In Complete — What Changed")
    ).toBeVisible();
  });
});
