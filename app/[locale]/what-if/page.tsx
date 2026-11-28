import { setRequestLocale } from "next-intl/server";
import { WhatIfLab } from "@/components/what-if/what-if-lab";

export default async function WhatIfPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <WhatIfLab />;
}
