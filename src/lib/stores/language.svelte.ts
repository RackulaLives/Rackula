/**
 * Language store (#183): the active UI locale, detected from the browser on
 * first visit and persisted once the user picks one explicitly.
 *
 * Resolution order on load:
 *   1. a valid locale stored under `rackula-language` (an explicit choice)
 *   2. the browser language (`navigator.language`), matched by primary subtag
 *   3. English
 *
 * The detected browser language is not persisted, so a user who never picks a
 * language keeps following their browser setting. Every access to `navigator`,
 * `document` and storage is guarded, so importing this module outside a
 * browser (build, prerender, tests without a DOM) is safe.
 *
 * No message catalogue is wired up yet: i18n tooling is owned by M011
 * (ADR-0002). Components read `getLanguage()` reactively, so a future
 * translation layer only has to follow this store.
 */
import { safeGetItem, safeSetItem } from "$lib/utils/safe-storage";

/** Locales the UI can be switched to, for language pickers. */
export const availableLocales = [
  "en",
  "de",
  "fr",
  "nl",
  "it",
  "es",
  "pl",
] as const;

export type Locale = (typeof availableLocales)[number];

export const DEFAULT_LOCALE: Locale = "en";

const STORAGE_KEY = "rackula-language";

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" &&
    (availableLocales as readonly string[]).includes(value)
  );
}

/**
 * Map a BCP 47 tag such as "de-AT" or "PT_br" to a supported locale by its
 * primary subtag, falling back to English when unsupported or missing.
 */
export function resolveLocale(tag: string | null | undefined): Locale {
  if (!tag) return DEFAULT_LOCALE;
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0];
  return isLocale(primary) ? primary : DEFAULT_LOCALE;
}

function detectBrowserLocale(): Locale {
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  return resolveLocale(navigator.language);
}

function loadInitialLocale(): Locale {
  const stored = safeGetItem(STORAGE_KEY);
  return isLocale(stored) ? stored : detectBrowserLocale();
}

function applyDocumentLang(locale: Locale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale;
}

const initialLocale = loadInitialLocale();
let current = $state<Locale>(initialLocale);
applyDocumentLang(initialLocale);

/** The active locale. Reactive when read inside components or effects. */
export function getLanguage(): Locale {
  return current;
}

/**
 * Switch the UI language and persist the choice. Unsupported values are
 * ignored so a stale or hand-crafted value can never leave the app without a
 * valid locale.
 */
export function setLanguage(locale: Locale): void {
  if (!isLocale(locale)) return;
  current = locale;
  safeSetItem(STORAGE_KEY, locale);
  applyDocumentLang(locale);
}

/** Reload the store from storage and the browser (primarily for testing). */
export function resetLanguageStore(): void {
  current = loadInitialLocale();
  applyDocumentLang(current);
}
