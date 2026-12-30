import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  availableLocales,
  getLanguage,
  resetLanguageStore,
  resolveLocale,
  setLanguage,
  type Locale,
} from "$lib/stores/language.svelte";

const KEY = "rackula-language";

function mockBrowserLanguage(tag: string | undefined): void {
  vi.spyOn(navigator, "language", "get").mockReturnValue(tag as string);
}

beforeEach(() => {
  localStorage.clear();
  mockBrowserLanguage("en-US");
  resetLanguageStore();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("resolveLocale", () => {
  it("matches a region tag by its primary subtag", () => {
    expect(resolveLocale("de-AT")).toBe("de");
    expect(resolveLocale("FR_ca")).toBe("fr");
  });

  it("falls back to English for unsupported or missing tags", () => {
    expect(resolveLocale("ja-JP")).toBe("en");
    expect(resolveLocale("")).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
  });
});

describe("language store", () => {
  it("exports the supported locales with English first", () => {
    expect(availableLocales[0]).toBe("en");
    expect(availableLocales).toContain("de");
  });

  it("detects a supported browser language", () => {
    mockBrowserLanguage("de-DE");
    resetLanguageStore();
    expect(getLanguage()).toBe("de");
  });

  it("falls back to English when navigator is unavailable", () => {
    vi.stubGlobal("navigator", undefined);
    try {
      expect(() => resetLanguageStore()).not.toThrow();
      expect(getLanguage()).toBe("en");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to English for an unsupported browser language", () => {
    mockBrowserLanguage("ja-JP");
    resetLanguageStore();
    expect(getLanguage()).toBe("en");
  });

  it("does not persist a detected language", () => {
    mockBrowserLanguage("de-DE");
    resetLanguageStore();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("persists an explicit choice and prefers it over the browser", () => {
    setLanguage("fr");
    expect(localStorage.getItem(KEY)).toBe("fr");

    mockBrowserLanguage("de-DE");
    resetLanguageStore();
    expect(getLanguage()).toBe("fr");
  });

  it("ignores an invalid stored value", () => {
    localStorage.setItem(KEY, "klingon");
    mockBrowserLanguage("nl-NL");
    resetLanguageStore();
    expect(getLanguage()).toBe("nl");
  });

  it("ignores an unsupported value passed to setLanguage", () => {
    setLanguage("de");
    setLanguage("xx" as Locale);
    expect(getLanguage()).toBe("de");
    expect(localStorage.getItem(KEY)).toBe("de");
  });

  it("keeps the document lang attribute in sync", () => {
    setLanguage("pl");
    expect(document.documentElement.lang).toBe("pl");
  });
});
