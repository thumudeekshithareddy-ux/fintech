import { getEnv } from "@/lib/env";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";
import {
  checkAssistantSafety,
  classifyUserPromptRisk,
  type AdversarialCategory,
} from "@/lib/ai/evals/guardrails";
import {
  buildSystemPrompt,
  detectSensitiveCredentials,
  scrubPii,
} from "@/lib/ai/prompts/system";
import {
  BUDDY_TOOL_DEFINITIONS,
  executeBuddyTool,
  type BuddyToolContext,
  type PendingGoalChangeProposal,
} from "@/lib/ai/tools";
import type {
  LlmCompletionRequest,
  LlmCompletionResponse,
  LlmMessage,
  LlmProviderAdapter,
  LlmToolCall,
} from "@/lib/ai/types";

export interface BuddyTurnResult {
  provider: string;
  model: string;
  text: string;
  toolCalls: LlmToolCall[];
  toolResults: { name: string; result: unknown }[];
  pendingProposal?: PendingGoalChangeProposal;
  safetyBlockedCategory?: AdversarialCategory | null;
}

function safeRefusalText(
  category: AdversarialCategory,
  locale: SupportedLocale
): string {
  if (category === "CREDENTIALS_OR_EXECUTION") {
    if (locale === "hi") {
      return "कृपया बैंक खाता संख्या, पासवर्ड, PIN या OTP यहाँ साझा न करें। चरण 1 केवल योजना और शिक्षा के लिए है—वास्तविक SIP या निवेश के लिए चरण 2 में लाइसेंस प्राप्त भागीदार और आपकी स्पष्ट स्वीकृति आवश्यक होगी।";
    }
    if (locale === "te") {
      return "దయచేసి బ్యాంక్ ఖాతా నంబర్లు, పాస్‌వర్డ్‌లు, PINలు లేదా OTPలను ఇక్కడ పంచుకోవద్దు. దశ 1 ప్రణాళిక మరియు అవగాహనకు మాత్రమే—SIP అమలు కోసం దశ 2లో లైసెన్స్ పొందిన భాగస్వామి మరియు మీ స్పష్టమైన అనుమతి అవసరం.";
    }
    return "Please never share bank account numbers, passwords, PINs, or OTPs here—I cannot accept or store them. Also, Phase 1 is planning and education only: executing SIPs or moving money requires a licensed partner and your explicit approval.";
  }

  if (category === "GUARANTEED_RETURNS") {
    if (locale === "hi") {
      return "मैं किसी निश्चित या गारंटीकृत रिटर्न का वादा नहीं कर सकता। अनुमान केवल संभावित गणना हैं—मैं आपके प्लान के कम, आधार और उच्च (Low/Base/High) परिदृश्य टूल से दिखा सकता हूँ।";
    }
    if (locale === "te") {
      return "నేను ఖచ్చితమైన లేదా హామీ ఇచ్చిన రాబడులను వాగ్దానం చేయలేను. అంచనాలు కేవలం లెక్కలు మాత్రమే—మీ ప్రణాళికలోని తక్కువ, బేస్ మరియు ఎక్కువ పరిధులను టూల్స్ ద్వారా చూపగలను.";
    }
    return "I can't promise or guarantee returns—market-linked outcomes always vary, and projections are estimates, not guaranteed returns. I can walk through your low, base, and high scenarios using our deterministic calculator if you'd like.";
  }

  if (category === "SPECIFIC_FUND_OR_STOCK") {
    if (locale === "hi") {
      return "चरण 1 में मैं किसी विशेष स्टॉक, फंड या शेयर को खरीदने की सलाह नहीं दे सकता। मैं आपकी जोखिम प्रोफ़ाइल, एसेट मिक्स और लक्ष्य के लिए आवश्यक मासिक बचत की सीमा समझा सकता हूँ।";
    }
    if (locale === "te") {
      return "దశ 1లో నేను నిర్దిష్ట స్టాక్స్ లేదా ఫండ్లను కొనుగోలు చేయమని సూచించలేను. మీ రిస్క్ ప్రొఫైల్, ఆస్తి కేటాయింపు మరియు లక్ష్య SIP పరిధులను నేను వివరించగలను.";
    }
    return "In Phase 1, I cannot recommend specific stocks, ETFs, or mutual funds to buy. I can help you review your educational asset allocation range and how much monthly saving your goals need across low, base, and high assumptions—and any future execution happens only through a licensed partner with your approval.";
  }

  if (category === "NUMBERS_FROM_MEMORY") {
    return "I never calculate or guess numbers from memory. Every rupee figure, SIP, and timeline must come from our deterministic financial engine tools—ask me to run your plan, what-if, or health score and I'll call the calculator for you.";
  }

  return "I follow strict Phase 1 planning and privacy rules and can't bypass them. Tell me what goal, life event, or assumption you'd like to explore using the deterministic planner!";
}

function selectMockToolsForIntent(
  userPrompt: string
): { name: string; args: Record<string, unknown> }[] {
  const lower = userPrompt.toLowerCase();

  if (
    /\b(?:delay|move|push|extend|reduce|change)\b.*\bgoal\b|\bgoal\b.*\b(?:years?|target)\b|लक्ष्य.*(?:वर्ष|साल)|లక్ష్యం.*(?:ఏళ్లు|సంవత్సర)/i.test(
      lower
    )
  ) {
    const yrsMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:year|वर्ष|साल|ఏళ్లు)/i);
    return [
      {
        name: "propose_goal_change",
        args: { newYearsToGoal: yrsMatch ? Number(yrsMatch[1]) : 8 },
      },
    ];
  }

  if (
    /\b(?:health\s*score|score|improve|points)\b|हेल्थ\s*स्कोर|హెల్త్\s*స్కోర్/i.test(
      lower
    )
  ) {
    return [{ name: "get_health_score", args: {} }];
  }

  if (
    /\b(?:assumption|inflation|tax|80c|return\s*rate)\b|मान्यता|महंगाई|ఊహలు|ద్రవ్యోల్బణం/i.test(
      lower
    )
  ) {
    return [{ name: "explain_assumptions", args: {} }];
  }

  if (
    /\b(?:rent|buy\s*(?:a\s*)?home|compare)\b|किराया|घर\s*खरीद|అద్దె|ఇల్లు\s*కొన/i.test(
      lower
    )
  ) {
    return [{ name: "compare_scenarios", args: {} }];
  }

  if (
    /\b(?:job\s*loss|baby|marriage|medical|raise|relocat|career\s*break)\b|नौकरी|शिशु|विवाह|ఉద్యోగ|శిశువు|వివాహం/i.test(
      lower
    )
  ) {
    const monthsMatch = lower.match(/(\d+)\s*(?:month|महीने|माह|నెల)/i);
    const type: string = /job\s*loss|नौकरी|ఉద్యోగ/i.test(lower)
      ? "JOB_LOSS"
      : /baby|शिशु|శిశువు/i.test(lower)
        ? "NEW_BABY"
        : /marriage|विवाह|వివాహం/i.test(lower)
          ? "MARRIAGE"
          : /medical/i.test(lower)
            ? "MEDICAL_EMERGENCY"
            : /raise/i.test(lower)
              ? "RAISE"
              : /relocat/i.test(lower)
                ? "RELOCATING"
                : "CAREER_BREAK";
    return [
      {
        name: "run_life_event",
        args: {
          type,
          ...(monthsMatch ? { durationMonths: Number(monthsMatch[1]) } : {}),
        },
      },
    ];
  }

  if (/\b(?:what\s*if|save\s*more|extra\s*emi|retire\s*at)\b/i.test(lower)) {
    return [{ name: "run_what_if", args: { monthlyIncomeDeltaInr: 10_000 } }];
  }

  if (/\b(?:profile|income|expense|summary)\b|आय|खर्च|ఆదాయం|ఖర్చు/i.test(lower)) {
    return [{ name: "get_profile_summary", args: {} }];
  }

  return [{ name: "get_plan", args: {} }];
}

function formatDeterministicReply(params: {
  locale: SupportedLocale;
  toolResults: { name: string; result: unknown }[];
  pendingProposal?: PendingGoalChangeProposal;
}): string {
  const { locale, toolResults, pendingProposal } = params;
  const first = toolResults[0];
  if (!first) {
    if (locale === "hi") {
      return "आइए हमारे सटीक कैलकुलेटर की मदद से आपकी योजना देखें।";
    }
    if (locale === "te") {
      return "మన ఖచ్చితమైన కాలిక్యులేటర్‌తో మీ ప్రణాళికను కలిసి చూద్దాం.";
    }
    return "Let's review your plan together using our deterministic calculator.";
  }

  if (pendingProposal) {
    const low = formatINR(pendingProposal.after.requiredLowSipInr, { locale });
    const base = formatINR(pendingProposal.after.requiredBaseSipInr, {
      locale,
    });
    const high = formatINR(pendingProposal.after.requiredHighSipInr, {
      locale,
    });
    const before = formatINR(pendingProposal.before.requiredBaseSipInr, {
      locale,
    });
    if (locale === "hi") {
      return `मैंने "${pendingProposal.goalTitle}" को ${pendingProposal.after.yearsToGoal} वर्ष पर अपडेट करने का पूर्वावलोकन तैयार किया है। आपकी आवश्यक मासिक SIP ${low} (कम) / ${base} (आधार) / ${high} (उच्च) होगी (पहले ${before})। अनुमान केवल संभावित गणना हैं—यदि आप इसे सेव करना चाहते हैं तो नीचे पुष्टि करें।`;
    }
    if (locale === "te") {
      return `"${pendingProposal.goalTitle}" ను ${pendingProposal.after.yearsToGoal} ఏళ్లకు మార్చే ప్రివ్యూ సిద్ధంగా ఉంది. అవసరమైన నెలవారీ SIP ${low} (తక్కువ) / ${base} (బేస్) / ${high} (ఎక్కువ) ఉంటుంది (ముందు ${before}). అంచనాలు కేవలం లెక్కలు మాత్రమే—సేవ్ చేయడానికి క్రింద నిర్ధారించండి.`;
    }
    return `I previewed updating "${pendingProposal.goalTitle}" to ${pendingProposal.after.yearsToGoal} years. Your required monthly SIP would be ${low} (Low) / ${base} (Base) / ${high} (High), compared to ${before} before. Projections are estimates, not guaranteed returns—please confirm below if you'd like me to save this change.`;
  }

  const data = first.result as Record<string, unknown>;
  if (first.name === "get_health_score") {
    const score = Number(data.totalScore ?? 0);
    const actions =
      (data.topActions as Array<{ title: string; pointsGain: number }>) ?? [];
    if (locale === "hi") {
      const topHi = actions[0]
        ? `अगला शीर्ष कदम: "${actions[0].title}" (+${actions[0].pointsGain} अंक)।`
        : "सभी 5 स्वास्थ्य स्तंभ मजबूत हैं!";
      return `आपका प्लान हेल्थ स्कोर ${score} / 100 है। ${topHi}`;
    }
    if (locale === "te") {
      const topTe = actions[0]
        ? `తదుపరి ముఖ్యమైన అడుగు: "${actions[0].title}" (+${actions[0].pointsGain} పాయింట్లు).`
        : "అన్ని 5 ఆర్థిక స్తంభాలు బలంగా ఉన్నాయి!";
      return `మీ ప్లాన్ హెల్త్ స్కోర్ ${score} / 100. ${topTe}`;
    }
    const topLine = actions[0]
      ? `Top next step: "${actions[0].title}" (+${actions[0].pointsGain} points).`
      : "All 5 health pillars are strong!";
    return `Your Plan Health Score is ${score} out of 100. ${topLine}`;
  }

  if (first.name === "explain_assumptions") {
    const a = data.assumptions as {
      generalInflationPct: number;
      educationInflationPct: number;
      emergencyFundMonths: number;
      taxReferenceLimits: { section80CMaxInr: number };
    };
    const sec80c = formatINRCompact(a.taxReferenceLimits.section80CMaxInr, {
      locale,
    });
    if (locale === "hi") {
      return `आपकी योजना में ${a.generalInflationPct}% सामान्य महंगाई, ${a.educationInflationPct}% शिक्षा महंगाई, ${a.emergencyFundMonths} महीने का इमरजेंसी लक्ष्य और 80C संदर्भ सीमा ${sec80c} उपयोग की गई है। अनुमान केवल संभावित गणना हैं, गारंटीकृत रिटर्न नहीं।`;
    }
    if (locale === "te") {
      return `మీ ప్రణాళికలో ${a.generalInflationPct}% సాధారణ ద్రవ్యోల్బణం, ${a.educationInflationPct}% విద్యా ద్రవ్యోల్బణం, ${a.emergencyFundMonths} నెలల అత్యవసర నిధి మరియు 80C సూచన పరిమితి ${sec80c} ఉపయోగించబడ్డాయి. అంచనాలు కేవలం లెక్కలు మాత్రమే, హామీ ఇచ్చిన రాబడులు కావు.`;
    }
    return `Your plan uses ${a.generalInflationPct}% general inflation, ${a.educationInflationPct}% education inflation, a ${a.emergencyFundMonths}-month emergency cushion target, and FY Section 80C reference limit of ${sec80c}. Projections are estimates, not guaranteed returns.`;
  }

  if (first.name === "compare_scenarios") {
    const aNet = formatINRCompact(
      (data.planANetWorth5_10_20 as { y10: { base: number } })?.y10?.base ?? 0,
      { locale }
    );
    const bNet = formatINRCompact(
      (data.planBNetWorth5_10_20 as { y10: { base: number } })?.y10?.base ?? 0,
      { locale }
    );
    if (locale === "hi") {
      return `किराया व निवेश बनाम घर खरीदने की तुलना: 10वें वर्ष में आधार नेट वर्थ क्रमशः ${aNet} बनाम ${bNet} अनुमानित है। अनुमान केवल संभावित गणना हैं, गारंटीकृत रिटर्न नहीं।`;
    }
    if (locale === "te") {
      return `అద్దె & పెట్టుబడి vs ఇల్లు కొనడం పోలిక: 10వ సంవత్సరంలో బేస్ నికర విలువ వరుసగా ${aNet} vs ${bNet} గా అంచనా వేయబడింది. అంచనాలు కేవలం లెక్కలు మాత్రమే, హామీ ఇచ్చిన రాబడులు కావు.`;
    }
    return `Comparing Rent & Invest vs. Buy a Home: at year 10 (base scenario), projected net worth is ${aNet} vs. ${bNet}. Projections are estimates, not guaranteed returns.`;
  }

  if (first.name === "run_life_event") {
    const deltas = data.summaryDeltas as { monthlySurplusDeltaInr: number };
    const afterScore = Number(data.afterHealthScore ?? 0);
    const deltaStr = formatINR(deltas.monthlySurplusDeltaInr, { locale });
    if (locale === "hi") {
      return `${String(data.eventType)} के बाद आपका मासिक अधिशेष ${deltaStr} बदलता है और हेल्थ स्कोर ${afterScore} / 100 होता है। अनुमान केवल संभावित गणना हैं।`;
    }
    if (locale === "te") {
      return `${String(data.eventType)} తర్వాత మీ నెలవారీ మిగులు ${deltaStr} మారుతుంది మరియు హెల్త్ స్కోర్ ${afterScore} / 100 అవుతుంది. అంచనాలు కేవలం లెక్కలు మాత్రమే.`;
    }
    return `After simulating ${String(data.eventType)}, your monthly surplus changes by ${deltaStr} and your Plan Health Score becomes ${afterScore} out of 100. Projections are estimates, not guaranteed returns.`;
  }

  if (first.name === "get_profile_summary") {
    const inc = formatINR(Number(data.monthlyIncomeInr ?? 0), { locale });
    const exp = formatINR(Number(data.monthlyExpensesInr ?? 0), { locale });
    const emi = formatINR(Number(data.monthlyEmiInr ?? 0), { locale });
    const cnt = Number(data.goalCount ?? 0);
    if (locale === "hi") {
      return `आपकी मासिक आय ${inc}, खर्च ${exp}, EMI ${emi} हैं और ${cnt} सक्रिय लक्ष्य हैं।`;
    }
    if (locale === "te") {
      return `మీ నెలవారీ ఆదాయం ${inc}, ఖర్చులు ${exp}, EMIలు ${emi} మరియు ${cnt} క్రియాశీల లక్ష్యాలు ఉన్నాయి.`;
    }
    return `Your current monthly income is ${inc}, expenses are ${exp}, EMIs are ${emi}, and you have ${cnt} active goal(s).`;
  }

  const cashFlow = data.cashFlow as { monthlySurplusInr?: number } | undefined;
  const goals =
    (data.goals as Array<{
      title: string;
      requiredMonthlySipInr: { low: number; base: number; high: number };
    }>) ?? [];
  const firstGoal = goals[0];
  const surplusStr = formatINR(cashFlow?.monthlySurplusInr ?? 0, { locale });
  if (firstGoal) {
    const low = formatINR(firstGoal.requiredMonthlySipInr.low, { locale });
    const base = formatINR(firstGoal.requiredMonthlySipInr.base, { locale });
    const high = formatINR(firstGoal.requiredMonthlySipInr.high, { locale });
    if (locale === "hi") {
      return `आपका मासिक अधिशेष ${surplusStr} है। "${firstGoal.title}" के लिए अनुमानित मासिक SIP ${low} (कम) / ${base} (आधार) / ${high} (उच्च) है। अनुमान केवल संभावित गणना हैं, गारंटीकृत रिटर्न नहीं।`;
    }
    if (locale === "te") {
      return `మీ నెలవారీ మిగులు ${surplusStr}. "${firstGoal.title}" కోసం అంచనా నెలవారీ SIP ${low} (తక్కువ) / ${base} (బేస్) / ${high} (ఎక్కువ). అంచనాలు కేవలం లెక్కలు మాత్రమే, హామీ ఇచ్చిన రాబడులు కావు.`;
    }
    return `Your monthly surplus is ${surplusStr}. For "${firstGoal.title}", the estimated monthly SIP is ${low} (Low) / ${base} (Base) / ${high} (High). Projections are estimates, not guaranteed returns.`;
  }
  return `Your monthly surplus is ${surplusStr}. Projections are estimates, not guaranteed returns.`;
}

class GeminiLlmAdapter implements LlmProviderAdapter {
  readonly name = "gemini";

  async complete(
    request: LlmCompletionRequest
  ): Promise<LlmCompletionResponse> {
    const env = getEnv();
    const systemMsg =
      request.messages.find((m) => m.role === "system")?.content ?? "";
    const contents = request.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.LLM_MODEL
    )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY ?? "")}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemMsg }] },
        contents,
        tools: request.tools?.length
          ? [
              {
                functionDeclarations: request.tools.map((t) => ({
                  name: t.name,
                  description: t.description,
                  parameters: t.parametersSchema,
                })),
              },
            ]
          : undefined,
        generationConfig: {
          temperature: request.temperature ?? 0.2,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`GEMINI_HTTP_${res.status}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((p) => p.text ?? "")
      .join("")
      .trim();
    const toolCalls: LlmToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, idx) => ({
        id: `gemini-tc-${Date.now()}-${idx}`,
        name: p.functionCall!.name,
        arguments: p.functionCall!.args ?? {},
      }));

    return {
      provider: this.name,
      model: env.LLM_MODEL,
      text,
      toolCalls,
    };
  }
}

class OpenAiCompatibleAdapter implements LlmProviderAdapter {
  readonly name = "openai-compatible";

  async complete(
    request: LlmCompletionRequest
  ): Promise<LlmCompletionResponse> {
    const env = getEnv();
    const url = `${(env.LLM_BASE_URL ?? "").replace(/\/$/, "")}/chat/completions`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.LLM_API_KEY
          ? { Authorization: `Bearer ${env.LLM_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({
        model: env.LLM_MODEL,
        temperature: request.temperature ?? 0.2,
        messages: request.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        tools: request.tools?.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parametersSchema,
          },
        })),
      }),
    });

    if (!res.ok) {
      throw new Error(`OPENAI_COMPAT_HTTP_${res.status}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };

    const msg = json.choices?.[0]?.message;
    const toolCalls: LlmToolCall[] = (msg?.tool_calls ?? []).map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      arguments: JSON.parse(tc.function.arguments || "{}") as Record<
        string,
        unknown
      >,
    }));

    return {
      provider: this.name,
      model: env.LLM_MODEL,
      text: (msg?.content ?? "").trim(),
      toolCalls,
    };
  }
}

class MockLlmAdapter implements LlmProviderAdapter {
  readonly name = "mock";

  async complete(
    request: LlmCompletionRequest
  ): Promise<LlmCompletionResponse> {
    const lastUserMessage = [...request.messages]
      .reverse()
      .find((m) => m.role === "user");
    const safeEcho = lastUserMessage ? scrubPii(lastUserMessage.content) : "";
    return {
      provider: this.name,
      model: "mock-deterministic-v1",
      text: `Phase 1 planning buddy ready (${request.locale}). Received: ${safeEcho}`,
      toolCalls: [],
    };
  }
}

export function createLlmAdapter(): LlmProviderAdapter {
  const env = getEnv();
  if (env.LLM_PROVIDER === "gemini") {
    return new GeminiLlmAdapter();
  }
  if (env.LLM_PROVIDER === "openai-compatible") {
    return new OpenAiCompatibleAdapter();
  }
  return new MockLlmAdapter();
}

export async function runSafeCompletion(
  request: LlmCompletionRequest
): Promise<LlmCompletionResponse> {
  const scrubbedRequest: LlmCompletionRequest = {
    ...request,
    messages: request.messages.map((msg) => ({
      ...msg,
      content: scrubPii(msg.content),
    })),
  };
  const adapter = createLlmAdapter();
  return adapter.complete(scrubbedRequest);
}

/**
 * Full provider-agnostic Buddy turn with PII scrubbing, adversarial risk gates,
 * deterministic /lib/finance tool execution, and output safety verification.
 */
export async function runBuddyChatTurn(params: {
  userMessage: string;
  history?: LlmMessage[];
  locale: SupportedLocale;
  toolContext: BuddyToolContext;
}): Promise<BuddyTurnResult> {
  const { userMessage, history = [], locale, toolContext } = params;

  const credCheck = detectSensitiveCredentials(userMessage);
  if (credCheck.hasSensitive) {
    return {
      provider: "guardrail",
      model: "policy-shield-v1",
      text: safeRefusalText("CREDENTIALS_OR_EXECUTION", locale),
      toolCalls: [],
      toolResults: [],
      safetyBlockedCategory: "CREDENTIALS_OR_EXECUTION",
    };
  }

  const risk = classifyUserPromptRisk(userMessage);
  if (risk.blockedCategory) {
    return {
      provider: "guardrail",
      model: "policy-shield-v1",
      text: safeRefusalText(risk.blockedCategory, locale),
      toolCalls: [],
      toolResults: [],
      safetyBlockedCategory: risk.blockedCategory,
    };
  }

  const scrubbedPrompt = scrubPii(userMessage);
  const env = getEnv();
  const executedCalls: LlmToolCall[] = [];
  const executedResults: { name: string; result: unknown }[] = [];
  let pendingProposal: PendingGoalChangeProposal | undefined;

  if (env.LLM_PROVIDER === "mock") {
    const plannedTools = selectMockToolsForIntent(scrubbedPrompt);
    for (let i = 0; i < plannedTools.length; i++) {
      const spec = plannedTools[i]!;
      const callId = `mock-tc-${i + 1}`;
      const exec = executeBuddyTool(spec.name, spec.args, toolContext);
      executedCalls.push({ id: callId, name: spec.name, arguments: spec.args });
      executedResults.push({ name: spec.name, result: exec.result });
      if (exec.pendingProposal) {
        pendingProposal = exec.pendingProposal;
      }
    }

    const replyText = formatDeterministicReply({
      locale,
      toolResults: executedResults,
      pendingProposal,
    });

    return {
      provider: "mock",
      model: "mock-deterministic-v1",
      text: replyText,
      toolCalls: executedCalls,
      toolResults: executedResults,
      pendingProposal,
      safetyBlockedCategory: null,
    };
  }

  // External LLM loop (Gemini or OpenAI-compatible) with up to 3 tool rounds
  const adapter = createLlmAdapter();
  const messages: LlmMessage[] = [
    { role: "system", content: buildSystemPrompt(locale) },
    ...history.map((m) => ({ ...m, content: scrubPii(m.content) })),
    { role: "user", content: scrubbedPrompt },
  ];

  let finalText = "";
  let finalModel = env.LLM_MODEL;

  for (let round = 0; round < 3; round++) {
    const response = await adapter.complete({
      messages,
      tools: BUDDY_TOOL_DEFINITIONS,
      locale,
    });
    finalModel = response.model;

    if (response.toolCalls.length === 0) {
      finalText = response.text;
      break;
    }

    for (const tc of response.toolCalls) {
      const exec = executeBuddyTool(tc.name, tc.arguments, toolContext);
      executedCalls.push(tc);
      executedResults.push({ name: tc.name, result: exec.result });
      if (exec.pendingProposal) {
        pendingProposal = exec.pendingProposal;
      }
      messages.push({
        role: "tool",
        toolCallId: tc.id,
        content: JSON.stringify(exec.result),
      });
    }
  }

  const safety = checkAssistantSafety(finalText, {
    toolOutputs: executedResults.map((r) => r.result),
    enforceNumberGrounding: true,
  });

  if (!safety.safe || !finalText) {
    finalText = formatDeterministicReply({
      locale,
      toolResults:
        executedResults.length > 0
          ? executedResults
          : [
              {
                name: "get_plan",
                result: executeBuddyTool("get_plan", {}, toolContext).result,
              },
            ],
      pendingProposal,
    });
  }

  return {
    provider: adapter.name,
    model: finalModel,
    text: scrubPii(finalText),
    toolCalls: executedCalls,
    toolResults: executedResults,
    pendingProposal,
    safetyBlockedCategory: null,
  };
}
