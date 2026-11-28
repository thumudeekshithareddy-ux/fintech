import { z } from "zod";
import { onboardingDataSchema } from "@/lib/onboarding/schema";

export const presetLifeEventTypeSchema = z.enum([
  "RAISE",
  "JOB_LOSS",
  "NEW_BABY",
  "BUYING_HOME",
  "MARRIAGE",
  "MEDICAL_EMERGENCY",
  "CAREER_BREAK",
  "RELOCATING",
  "CUSTOM",
]);

export const lifeEventSpecSchema = z.object({
  id: z.string().min(1).max(80),
  type: presetLifeEventTypeSchema,
  title: z.string().trim().min(1).max(100),
  durationMonths: z.number().int().min(0).max(120).optional(),
  incomeDeltaPct: z.number().min(-100).max(500).optional(),
  monthlyIncomeDeltaInr: z.number().min(-10_000_000).max(10_000_000).optional(),
  monthlyExpenseDeltaInr: z
    .number()
    .min(-10_000_000)
    .max(10_000_000)
    .optional(),
  oneTimeCostInr: z.number().min(0).max(500_000_000).optional(),
  homeBudgetInr: z.number().min(0).max(500_000_000).optional(),
  extraDebtEmiInr: z.number().min(0).max(10_000_000).optional(),
  extraDependents: z.number().int().min(0).max(10).optional(),
});

export const tradeoffSlidersSchema = z.object({
  retirementAge: z.number().int().min(35).max(85).optional(),
  homeBudgetInr: z.number().min(100_000).max(500_000_000).optional(),
  monthlySavingInr: z.number().min(0).max(50_000_000).optional(),
  returnShiftPct: z.number().min(-6).max(6).optional(),
});

export const createScenarioBodySchema = z.object({
  name: z.string().trim().min(1, "Please enter a scenario name").max(80),
  description: z.string().trim().max(240).optional(),
  events: z.array(lifeEventSpecSchema).max(20),
  sliders: tradeoffSlidersSchema,
  onboardingDraft: onboardingDataSchema.optional(),
});

export type SavedScenarioRecord = {
  id: string;
  name: string;
  description?: string | null;
  events: z.infer<typeof lifeEventSpecSchema>[];
  sliders: z.infer<typeof tradeoffSlidersSchema>;
  createdAt: string;
};
