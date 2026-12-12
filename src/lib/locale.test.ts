import {
  DEFAULT_LOCALE,
  intlLocale,
  isLocale,
  localeDirection,
  localeFromAcceptLanguage,
  resolveLocale,
} from "./locale";

describe("isLocale", () => {
  it("accepts only the supported languages", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("he")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale("he-IL")).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe("localeDirection", () => {
  it("is right to left for Hebrew only", () => {
    expect(localeDirection("he")).toBe("rtl");
    expect(localeDirection("en")).toBe("ltr");
  });
});

describe("intlLocale", () => {
  it("keeps English on the app's existing en-US formats", () => {
    expect(intlLocale("en")).toBe("en-US");
    expect(intlLocale("he")).toBe("he-IL");
  });
});

describe("localeFromAcceptLanguage", () => {
  it("ignores the region", () => {
    expect(localeFromAcceptLanguage("he-IL,he;q=0.9,en;q=0.8")).toBe("he");
    expect(localeFromAcceptLanguage("en-GB")).toBe("en");
  });

  it("takes the highest-weighted supported language", () => {
    expect(localeFromAcceptLanguage("fr;q=1, en;q=0.5, he;q=0.8")).toBe("he");
    expect(localeFromAcceptLanguage("en, he")).toBe("en");
  });

  it("skips languages the app doesn't support", () => {
    expect(localeFromAcceptLanguage("fr-FR,de;q=0.9,he;q=0.1")).toBe("he");
  });

  it("treats the legacy iw tag as Hebrew", () => {
    expect(localeFromAcceptLanguage("iw-IL")).toBe("he");
  });

  it("ignores languages weighted zero", () => {
    expect(localeFromAcceptLanguage("he;q=0, en;q=0.5")).toBe("en");
  });

  it("is null when nothing is supported or there's no header", () => {
    expect(localeFromAcceptLanguage("fr,de")).toBeNull();
    expect(localeFromAcceptLanguage("")).toBeNull();
    expect(localeFromAcceptLanguage(null)).toBeNull();
  });
});

describe("resolveLocale", () => {
  it("prefers the saved choice", () => {
    expect(resolveLocale({ cookie: "he", acceptLanguage: "en-US" })).toBe("he");
  });

  it("falls back to the browser when the saved choice is missing or unsupported", () => {
    expect(resolveLocale({ cookie: undefined, acceptLanguage: "he-IL" })).toBe("he");
    expect(resolveLocale({ cookie: "xx", acceptLanguage: "he-IL" })).toBe("he");
  });

  it("falls back to English last", () => {
    expect(resolveLocale({ cookie: null, acceptLanguage: "fr" })).toBe(DEFAULT_LOCALE);
    expect(resolveLocale({})).toBe("en");
  });
});
