/**
 * Central locale registry for FutureBuddy.
 *
 * Currently active in routing & bundles: en, hi, te.
 * Structure-ready planned locales: ta (Tamil), kn (Kannada), mr (Marathi), bn (Bengali).
 * To activate a planned locale:
 *   1. Add `locales/<code>.json` matching `locales/en.json` keys.
 *   2. Add `<code>` to `ACTIVE_LOCALES`.
 */

export const ACTIVE_LOCALES = ["en", "hi", "te"] as const;
export const PLANNED_LOCALES = ["ta", "kn", "mr", "bn"] as const;

export type ActiveLocale = (typeof ACTIVE_LOCALES)[number];
export type SupportedLocale = ActiveLocale | (typeof PLANNED_LOCALES)[number];

export interface LocaleMetadata {
  code: SupportedLocale;
  intlTag: string;
  speechTag: string;
  nativeLabel: string;
  compactUnits: { lakh: string; crore: string };
  active: boolean;
}

export const LOCALE_METADATA: Record<SupportedLocale, LocaleMetadata> = {
  en: {
    code: "en",
    intlTag: "en-IN",
    speechTag: "en-IN",
    nativeLabel: "English",
    compactUnits: { lakh: "L", crore: "Cr" },
    active: true,
  },
  hi: {
    code: "hi",
    intlTag: "hi-IN",
    speechTag: "hi-IN",
    nativeLabel: "हिन्दी",
    compactUnits: { lakh: "लाख", crore: "करोड़" },
    active: true,
  },
  te: {
    code: "te",
    intlTag: "te-IN",
    speechTag: "te-IN",
    nativeLabel: "తెలుగు",
    compactUnits: { lakh: "లక్షలు", crore: "కోట్లు" },
    active: true,
  },
  ta: {
    code: "ta",
    intlTag: "ta-IN",
    speechTag: "ta-IN",
    nativeLabel: "தமிழ்",
    compactUnits: { lakh: "லட்சம்", crore: "கோடி" },
    active: false,
  },
  kn: {
    code: "kn",
    intlTag: "kn-IN",
    speechTag: "kn-IN",
    nativeLabel: "ಕನ್ನಡ",
    compactUnits: { lakh: "ಲಕ್ಷ", crore: "ಕೋಟಿ" },
    active: false,
  },
  mr: {
    code: "mr",
    intlTag: "mr-IN",
    speechTag: "mr-IN",
    nativeLabel: "मराठी",
    compactUnits: { lakh: "लाख", crore: "कोटी" },
    active: false,
  },
  bn: {
    code: "bn",
    intlTag: "bn-IN",
    speechTag: "bn-IN",
    nativeLabel: "বাংলা",
    compactUnits: { lakh: "লক্ষ", crore: "কোটি" },
    active: false,
  },
};

export function getLocaleMetadata(locale: string): LocaleMetadata {
  if (locale in LOCALE_METADATA) {
    return LOCALE_METADATA[locale as SupportedLocale];
  }
  return LOCALE_METADATA.en;
}
