import { expect, test } from "@playwright/test";

test.describe("FutureBuddy i18n (Hindi/Telugu/Regional), Voice Controls, Habits & Tax Nudges", () => {
  test("displays Hindi dashboard habits/milestones with toggle persistence, FY tax nudges, and Hindi buddy chat with voice fallback", async ({
    page,
  }) => {
    // Seed onboarding profile via /en/onboarding
    await page.goto("/en/onboarding");
    await page.getByRole("checkbox").first().check();
    for (let i = 0; i < 6; i++) {
      await page.getByRole("button", { name: /Save & continue/i }).click();
    }
    await page.getByRole("button", { name: /See my plan summary/i }).click();

    // 1. Switch to Hindi Dashboard and inspect Habits + Tax Nudges
    await page.goto("/hi/dashboard");
    await expect(
      page.getByText("अच्छी आदतों की स्ट्रीक और मील के पत्थर")
    ).toBeVisible();
    await expect(page.getByText("टैक्स बचत संकेत और वर्ष-अंत रिमाइंडर")).toBeVisible();
    await expect(page.getByText(/FY 20\d{2}-\d{2}/)).toBeVisible();
    await expect(page.getByText(/31 मार्च में \d+ दिन शेष/)).toBeVisible();

    // Emergency cushion milestone badges (25 / 50 / 75 / 100%)
    await expect(page.getByText("25%").first()).toBeVisible();
    await expect(page.getByText("50%").first()).toBeVisible();
    await expect(page.getByText("75%").first()).toBeVisible();
    await expect(page.getByText("100%").first()).toBeVisible();

    // Toggle gamification off and verify persistence across reload
    const gamificationToggle = page.getByLabel("स्ट्रीक व सेलिब्रेशन दिखाएं");
    await gamificationToggle.uncheck();
    await expect(page.getByText(/स्ट्रीक और सेलिब्रेशन बंद हैं/i)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/स्ट्रीक और सेलिब्रेशन बंद हैं/i)).toBeVisible();
    await page.getByLabel("स्ट्रीक व सेलिब्रेशन दिखाएं").check();

    // Switch tax regime to New Tax Regime and back to Old Tax Regime
    await page.getByRole("button", { name: "नई कर व्यवस्था" }).click();
    await expect(page.getByText(/नई कर व्यवस्था \(New Regime\)/)).toBeVisible();
    await page.getByRole("button", { name: "पुरानी कर व्यवस्था" }).click();
    await expect(page.getByText(/80C ₹/)).toBeVisible();

    // 2. Switch to Hindi Chat Buddy & verify Hindi reply + voice UI/fallback
    await page.goto("/hi/chat");
    await expect(page.getByText("FutureBuddy चैट और मासिक चेक-इन")).toBeVisible();

    const voiceBtnCount = await page
      .getByRole("button", { name: /आवाज़ से बोलें/i })
      .count();
    if (voiceBtnCount === 0) {
      await expect(
        page.getByText(/इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है/i)
      ).toBeVisible();
    }

    await page
      .getByRole("button", {
        name: "मेरा प्लान हेल्थ स्कोर और अगला कदम क्या है?",
      })
      .click();
    await expect(page.getByText(/get_health_score/i)).toBeVisible();
    await expect(page.getByText(/प्लान हेल्थ स्कोर 100 में से/i)).toBeVisible();

    // 3. Spot check Telugu route loads localized heading cleanly
    await page.goto("/te/dashboard");
    await expect(page.getByText("అలవాట్ల స్ట్రీక్‌లు & మైలురాళ్ళు")).toBeVisible();
    await expect(
      page.getByText("పన్ను ఆదా సూచనలు & సంవత్సరాంత రిమైండర్లు")
    ).toBeVisible();
  });
});
