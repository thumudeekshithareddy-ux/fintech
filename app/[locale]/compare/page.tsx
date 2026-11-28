import { setRequestLocale } from "next-intl/server";
import { ScenarioComparisonView } from "@/components/compare/scenario-comparison-view";

export default async function ComparePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <ScenarioComparisonView />;
}
