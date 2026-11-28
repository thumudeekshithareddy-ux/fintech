import {
  getLocaleMetadata,
  type ActiveLocale,
  type SupportedLocale,
} from "@/lib/i18n/config";

export type { ActiveLocale, SupportedLocale };

/**
 * Formats an INR amount using the Indian numbering system (12,34,567).
 */
export function formatINR(
  amount: number,
  options?: {
    locale?: SupportedLocale;
    maximumFractionDigits?: number;
    showSymbol?: boolean;
  }
): string {
  if (!Number.isFinite(amount)) {
    return "₹0";
  }

  const locale = options?.locale ?? "en";
  const maxFractionDigits = options?.maximumFractionDigits ?? 0;
  const showSymbol = options?.showSymbol ?? true;
  const intlLocale = getLocaleMetadata(locale).intlTag;

  const rounded = maxFractionDigits === 0 ? Math.round(amount) : amount;

  if (!showSymbol) {
    return new Intl.NumberFormat(intlLocale, {
      maximumFractionDigits: maxFractionDigits,
    }).format(rounded);
  }

  return new Intl.NumberFormat(intlLocale, {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: maxFractionDigits,
  }).format(rounded);
}

/**
 * Formats an INR amount in compact Indian units (K, Lakh, Crore).
 */
export function formatINRCompact(
  amount: number,
  options?: {
    locale?: SupportedLocale;
    decimals?: number;
  }
): string {
  if (!Number.isFinite(amount)) {
    return "₹0";
  }

  const locale = options?.locale ?? "en";
  const decimals = options?.decimals ?? 2;
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  const labels = getLocaleMetadata(locale).compactUnits;

  const formatTrimmed = (value: number): string => {
    const fixed = value.toFixed(decimals);
    return fixed.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
  };

  if (abs >= 1_00_00_000) {
    return `${sign}₹${formatTrimmed(abs / 1_00_00_000)} ${labels.crore}`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${formatTrimmed(abs / 1_00_000)} ${labels.lakh}`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${formatTrimmed(abs / 1_000)}K`;
  }

  return `${sign}${formatINR(abs, { locale, maximumFractionDigits: 0 })}`;
}
