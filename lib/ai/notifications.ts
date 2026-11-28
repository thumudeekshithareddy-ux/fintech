import { buildSystemPrompt, scrubPii } from "@/lib/ai/prompts/system";
import { checkAssistantSafety } from "@/lib/ai/evals/guardrails";
import { createLlmAdapter } from "@/lib/ai/wrapper";
import type { ScheduledNotificationSpec } from "@/lib/finance";
import type { SupportedLocale } from "@/lib/format/inr";

/**
 * Phrases a deterministically-triggered notification cleanly.
 * The trigger facts and numbers come strictly from `/lib/finance`;
 * when LLM_PROVIDER=mock or guardrails detect any violation, returns safe deterministic copy.
 */
export async function phraseScheduledNotification(params: {
  spec: ScheduledNotificationSpec;
  locale: SupportedLocale;
}): Promise<{ headline: string; message: string; phrasedBy: string }> {
  const { spec, locale } = params;

  const localizedFallback = buildLocalizedFallback(spec, locale);
  const adapter = createLlmAdapter();

  if (adapter.name === "mock") {
    return { ...localizedFallback, phrasedBy: "deterministic-template" };
  }

  try {
    const prompt = scrubPii(
      `Rephrase this notification warmly in ${locale === "hi" ? "Hindi" : locale === "te" ? "Telugu" : "plain English"} in 1-2 short sentences without changing any number or recommending products: Headline="${spec.defaultHeadline}". Facts=${JSON.stringify(spec.facts)}. Draft="${spec.defaultMessage}"`
    );
    const res = await adapter.complete({
      locale,
      messages: [
        { role: "system", content: buildSystemPrompt(locale) },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
    });

    const candidate = scrubPii(res.text).trim();
    const safety = checkAssistantSafety(candidate, {
      toolOutputs: [spec.facts],
      enforceNumberGrounding: true,
    });
    if (!candidate || !safety.safe) {
      return { ...localizedFallback, phrasedBy: "deterministic-fallback" };
    }
    return {
      headline: localizedFallback.headline,
      message: candidate,
      phrasedBy: `${res.provider}:${res.model}`,
    };
  } catch {
    return { ...localizedFallback, phrasedBy: "deterministic-fallback" };
  }
}

function buildLocalizedFallback(
  spec: ScheduledNotificationSpec,
  locale: SupportedLocale
): { headline: string; message: string } {
  if (locale === "hi") {
    switch (spec.type) {
      case "MONTHLY_REVIEW":
        return {
          headline: `मासिक योजना समीक्षा (${spec.facts.monthKey})`,
          message: `आपका प्लान हेल्थ स्कोर ${spec.facts.healthScore}/100 है और मासिक आधार SIP लक्ष्य ₹${Number(spec.facts.requiredBaseSipInr).toLocaleString("en-IN")} है।`,
        };
      case "CHECKIN_REMINDER":
        return {
          headline: `2-मिनट का मासिक चेक-इन (${spec.facts.monthKey})`,
          message:
            "अपनी बचत आदत की स्ट्रीक और हेल्थ स्कोर अपडेट रखने के लिए इस महीने का त्वरित चेक-इन पूरा करें।",
        };
      case "OFF_TRACK_ALERT":
        return {
          headline: "बचत लक्ष्य से अंतर की सूचना",
          message: `इस महीने की बचत आधार लक्ष्य से ₹${Number(spec.facts.shortfallInr).toLocaleString("en-IN")} कम है—शांति से अपने लक्ष्य या बजट विकल्प देखें।`,
        };
      case "TAX_DEADLINE":
        return {
          headline: `टैक्स-बचत रिमाइंडर (${spec.facts.financialYear})`,
          message: `31 मार्च से ${spec.facts.daysUntilYearEnd} दिन पहले: पुरानी कर व्यवस्था में 80C की शेष संदर्भ सीमा ₹${Number(spec.facts.remaining80CInr).toLocaleString("en-IN")} है।`,
        };
    }
  }

  if (locale === "te") {
    switch (spec.type) {
      case "MONTHLY_REVIEW":
        return {
          headline: `నెలవారీ ప్రణాళిక సమీక్ష (${spec.facts.monthKey})`,
          message: `మీ ప్లాన్ హెల్త్ స్కోర్ ${spec.facts.healthScore}/100 మరియు నెలవారీ బేస్ SIP లక్ష్యం ₹${Number(spec.facts.requiredBaseSipInr).toLocaleString("en-IN")}.`,
        };
      case "CHECKIN_REMINDER":
        return {
          headline: `2-నిమిషాల చెక్-ఇన్ రిమైండర్ (${spec.facts.monthKey})`,
          message:
            "మీ పొదుపు స్ట్రీక్ మరియు హెల్త్ స్కోర్‌ను తాజాగా ఉంచడానికి ఈ నెల చెక్-ఇన్ పూర్తి చేయండి.",
        };
      case "OFF_TRACK_ALERT":
        return {
          headline: "పొదుపు లక్ష్య వ్యత్యాస సూచన",
          message: `మీ నెలవారీ పొదుపు బేస్ లక్ష్యం కంటే ₹${Number(spec.facts.shortfallInr).toLocaleString("en-IN")} తక్కువగా ఉంది.`,
        };
      case "TAX_DEADLINE":
        return {
          headline: `పన్ను ఆదా రిమైండర్ (${spec.facts.financialYear})`,
          message: `మార్చి 31కి ముందు ${spec.facts.daysUntilYearEnd} రోజులు మిగిలి ఉన్నాయి.`,
        };
    }
  }

  return {
    headline: spec.defaultHeadline,
    message: spec.defaultMessage,
  };
}
