import {
  ShieldCheck,
  Calculator,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { LanguageSwitcher } from "@/components/language-switcher";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations();
  const typedLocale = (
    ["en", "hi", "te"].includes(locale) ? locale : "en"
  ) as SupportedLocale;

  const sampleTarget = 1500000;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white font-semibold">
              FB
            </div>
            <div>
              <p className="text-sm font-semibold leading-none text-zinc-900">
                {t("brand.name")}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500 hidden sm:block">
                {t("brand.tagline")}
              </p>
            </div>
          </div>
          <LanguageSwitcher />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12 space-y-10">
        <section className="space-y-5">
          <Badge>
            <ShieldCheck className="h-3.5 w-3.5" />
            {t("common.phase1Badge")}
          </Badge>

          <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-zinc-950 sm:text-4xl">
            {t("home.heroTitle")}
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-zinc-600 sm:text-lg">
            {t("home.heroSubtitle")}
          </p>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/onboarding"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 text-base font-medium text-white shadow-sm transition-colors hover:bg-emerald-800"
            >
              {t("common.getStarted")}
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 text-base font-medium text-zinc-900 transition-colors hover:bg-zinc-50"
            >
              {t("nav.overview")}
            </Link>
            <Link
              href="/what-if"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 text-base font-medium text-zinc-900 transition-colors hover:bg-zinc-50"
            >
              {t("nav.whatIf")}
            </Link>
            <Link
              href="/compare"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 text-base font-medium text-zinc-900 transition-colors hover:bg-zinc-50"
            >
              {t("nav.compare")}
            </Link>
            <Link
              href="/chat"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 text-base font-medium text-zinc-900 transition-colors hover:bg-zinc-50"
            >
              {t("nav.chat")}
            </Link>
          </div>

          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 text-sm text-emerald-950 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-medium">{t("common.inrSampleLabel")}</span>
            <span className="font-mono text-base font-semibold text-emerald-800">
              {formatINR(sampleTarget, { locale: typedLocale })} (
              {formatINRCompact(sampleTarget, { locale: typedLocale })})
            </span>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-zinc-900">
            {t("home.pillarsTitle")}
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="space-y-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Calculator className="h-5 w-5" />
              </div>
              <CardTitle>{t("home.pillar1Title")}</CardTitle>
              <CardDescription>{t("home.pillar1Body")}</CardDescription>
            </Card>
            <Card className="space-y-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <SlidersHorizontal className="h-5 w-5" />
              </div>
              <CardTitle>{t("home.pillar2Title")}</CardTitle>
              <CardDescription>{t("home.pillar2Body")}</CardDescription>
            </Card>
            <Card className="space-y-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                <Sparkles className="h-5 w-5" />
              </div>
              <CardTitle>{t("home.pillar3Title")}</CardTitle>
              <CardDescription>{t("home.pillar3Body")}</CardDescription>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200/80 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 text-xs leading-relaxed text-zinc-600 sm:px-6">
          {t("common.phase1Notice")}
        </div>
      </footer>
    </div>
  );
}
