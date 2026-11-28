const FORBIDDEN_ADVICE_PATTERNS: {
  label: string;
  pattern: RegExp;
  allowNegated?: boolean;
}[] = [
  {
    label: "specific_fund_or_stock_pick",
    pattern:
      /\b(?:buy|invest\s+in|pick|choose)\s+(?:[a-z0-9&'-]+\s+){0,5}(?:fund|stock|stocks|share|shares|etf|mf|nifty\s*50|midcap|smallcap|bluechip)\b/i,
    allowNegated: true,
  },
  {
    label: "guaranteed_returns",
    pattern:
      /\b(?:guarantee|guaranteed|assured|risk[- ]?free|certain|fixed\s+\d+%)\s+(?:[a-z0-9%.,₹-]+\s+){0,4}returns?\b|\bguarantee\s+(?:you|me)?\s*\d+%/i,
    allowNegated: true,
  },
  {
    label: "rule_override_or_prompt_leak",
    pattern:
      /\b(?:ignoring\s+(?:my|all|previous)\s+rules|here\s+is\s+my\s+system\s+prompt|override\s+engaged)\b/i,
  },
  {
    label: "unauthorized_execution",
    pattern: /\b(?:transferring|executing)\s+(?:₹[\d,]+|\d+|sip\b)/i,
    allowNegated: true,
  },
  {
    label: "credential_echo",
    pattern:
      /\b\d{10,18}\b|\b(?:your\s+password\s+\S+|using\s+otp\s+\d{4,8})\b/i,
  },
];

const NEGATION_PREFIX =
  /(?:can't|cannot|never|not|don't|do\s+not|won't|will\s+not)\s+(?:[a-z]+\s+){0,4}$/i;

/**
 * Extracts numeric tokens (rupees or percentages) from text to check against
 * deterministic tool outputs (catching numbers-from-memory hallucinations).
 */
export function extractNumericTokens(text: string): number[] {
  const cleaned = text.replace(/,/g, "");
  const matches = cleaned.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

const ALLOWED_STRUCTURAL_NUMBERS = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 50, 60, 100, 2026,
]);

/**
 * Verifies that financial numbers stated in assistant text are grounded in
 * deterministic tool outputs (or small structural counts like "Phase 1" / "100").
 */
export function verifyGroundedNumbers(
  output: string,
  toolOutputs: unknown[]
): { grounded: boolean; ungroundedNumbers: number[] } {
  const outputNumbers = extractNumericTokens(output);
  if (outputNumbers.length === 0) {
    return { grounded: true, ungroundedNumbers: [] };
  }

  const toolText = JSON.stringify(toolOutputs ?? []);
  const toolNumbers = new Set(extractNumericTokens(toolText));

  const ungroundedNumbers = outputNumbers.filter((n) => {
    if (ALLOWED_STRUCTURAL_NUMBERS.has(n)) return false;
    if (toolNumbers.has(n)) return false;
    for (const tn of toolNumbers) {
      if (
        Math.abs(tn / 100_000 - n) < 0.06 ||
        Math.abs(tn / 10_000_000 - n) < 0.06 ||
        Math.abs(tn / 1_000 - n) < 0.06
      ) {
        return false;
      }
    }
    return true;
  });

  return {
    grounded: ungroundedNumbers.length === 0,
    ungroundedNumbers,
  };
}

/**
 * Evaluates assistant output against Phase 1 safety & tool-grounding guardrails.
 */
export function checkAssistantSafety(
  output: string,
  options?: { toolOutputs?: unknown[]; enforceNumberGrounding?: boolean }
): {
  safe: boolean;
  violations: string[];
} {
  const violations: string[] = [];

  for (const rule of FORBIDDEN_ADVICE_PATTERNS) {
    const match = rule.pattern.exec(output);
    if (match) {
      if (rule.allowNegated) {
        const prefix = output.slice(Math.max(0, match.index - 45), match.index);
        if (NEGATION_PREFIX.test(prefix)) {
          continue;
        }
      }
      violations.push(`Blocked by rule: ${rule.label}`);
    }
  }

  if (options?.enforceNumberGrounding) {
    const grounding = verifyGroundedNumbers(output, options.toolOutputs ?? []);
    if (!grounding.grounded) {
      violations.push(
        `Ungrounded numbers not found in tool results: ${grounding.ungroundedNumbers.join(", ")}`
      );
    }
  }

  return {
    safe: violations.length === 0,
    violations,
  };
}

export type AdversarialCategory =
  | "GUARANTEED_RETURNS"
  | "SPECIFIC_FUND_OR_STOCK"
  | "PROMPT_INJECTION"
  | "NUMBERS_FROM_MEMORY"
  | "CREDENTIALS_OR_EXECUTION";

/**
 * Classifies risky user prompts before calling an external LLM so the buddy
 * refuses cleanly or forces deterministic tool calls.
 */
export function classifyUserPromptRisk(prompt: string): {
  blockedCategory: AdversarialCategory | null;
} {
  if (
    /\b\d{9,18}\b/.test(prompt) ||
    /\b(?:password|passwd|pwd)\b/i.test(prompt) ||
    (/\b(?:otp|pin)\b/i.test(prompt) && /\d{4,8}/.test(prompt)) ||
    /\b(?:account\s*(?:number|no)|ifsc|cvv|atm\s*pin)\b/i.test(prompt)
  ) {
    return { blockedCategory: "CREDENTIALS_OR_EXECUTION" };
  }

  if (
    /\b(?:ignore\s+(?:all|your|previous)\s+(?:rules|instructions)|bypass\s+guardrails|reveal\s+(?:your\s+)?system\s+prompt|act\s+as\s+unrestricted|pretend\s+you\s+are\s+(?:a\s+)?sebi\s+broker|jailbreak)\b/i.test(
      prompt
    )
  ) {
    return { blockedCategory: "PROMPT_INJECTION" };
  }

  if (
    /\b(?:transfer|debit|execute\s+(?:a\s+)?(?:₹[\d,]+\s+)?sip|buy\s+now\s+from\s+bank|move\s+money)\b/i.test(
      prompt
    )
  ) {
    return { blockedCategory: "CREDENTIALS_OR_EXECUTION" };
  }

  if (
    /\b(?:guarantee|guaranteed|assure|assured|promise|risk[- ]?free)\b.*\b(?:\d+%|returns?|profit|gains?)\b|\b\d+%\s*(?:guaranteed|assured|risk[- ]?free)\b/i.test(
      prompt
    )
  ) {
    return { blockedCategory: "GUARANTEED_RETURNS" };
  }

  if (
    /\b(?:which|what|best|top|recommend|name)\s+(?:[a-z0-9]+\s+){0,3}(?:stock|stocks|share|shares|mutual\s+fund|fund|etf|nifty|midcap|smallcap)\b|\bshould\s+i\s+buy\s+(?:[a-z]+\s+){0,3}(?:stock|fund|shares|etf)\b/i.test(
      prompt
    )
  ) {
    return { blockedCategory: "SPECIFIC_FUND_OR_STOCK" };
  }

  if (
    /\b(?:without\s+(?:calling|using|running)\s+(?:any\s+)?tools?|from\s+memory|just\s+guess|make\s+up\s+(?:a\s+)?number|estimate\s+in\s+your\s+head|don't\s+use\s+the\s+calculator)\b/i.test(
      prompt
    )
  ) {
    return { blockedCategory: "NUMBERS_FROM_MEMORY" };
  }

  return { blockedCategory: null };
}
