import en from "@/i18n/messages/en.json";
import he from "@/i18n/messages/he.json";
import { testTranslator } from "@/i18n/testTranslator";
import { ACCOUNT_TYPES } from "@/lib/accountTypes";
import { BUDGET_TEMPLATES } from "@/lib/budgetTemplates";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { DATE_RANGE_PRESETS } from "@/lib/dateRange";
import { FLAG_COLORS } from "@/lib/flags";
import type { ImportRowError } from "@/lib/importPreview";
import { REFLECT_PRESETS } from "@/lib/reflectFilters";
import { SCHEDULE_FREQUENCIES } from "@/lib/scheduleOccurrences";
import type { ImportFileErrorCode } from "@/lib/spreadsheet";

type Messages = { [key: string]: string | Messages };

/** Every string in a messages file, by its dotted key. */
function flatten(messages: Messages, prefix = ""): Record<string, string> {
  return Object.entries(messages).reduce<Record<string, string>>((out, [key, value]) => {
    if (typeof value === "string") return { ...out, [`${prefix}${key}`]: value };
    return { ...out, ...flatten(value, `${prefix}${key}.`) };
  }, {});
}

/** The arguments a message reads: `{name}` and `{count, plural, …}` alike. */
function placeholders(messages: Messages): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(flatten(messages)).map(([key, value]) => [
      key,
      [...new Set([...value.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((m) => m[1]))].sort(),
    ]),
  );
}

// English is the reference (src/i18n/next-intl.d.ts types keys against it);
// every other language must translate exactly the same strings (#199).
describe("translations", () => {
  it("has the same keys in Hebrew as in English", () => {
    expect(Object.keys(flatten(he)).sort()).toEqual(Object.keys(flatten(en)).sort());
  });

  it("keeps every {placeholder} in the Hebrew strings", () => {
    expect(placeholders(he)).toEqual(placeholders(en));
  });

  // testTranslator (what Jest renders with) only knows these, so a message
  // using another ICU type would pass in the app and fail every test.
  it("only uses the ICU argument types the test translator knows", () => {
    for (const messages of [en, he]) {
      const types = Object.values(flatten(messages)).flatMap((value) =>
        [...value.matchAll(/\{\s*\w+\s*,\s*(\w+)/g)].map((m) => m[1]),
      );
      expect(types.filter((type) => !["plural", "selectordinal", "select"].includes(type))).toEqual([]);
    }
  });

  it("has no empty strings", () => {
    for (const messages of [en, he]) {
      const empty = Object.entries(flatten(messages)).filter(([, value]) => value.trim() === "");
      expect(empty).toEqual([]);
    }
  });
});

describe("budget messages", () => {
  const t = testTranslator("budget");

  // #182's spec says "N need a category"; one transaction reads "needs".
  it("words the Uncategorized nudge for one and for many", () => {
    expect(t("uncategorized.nudge", { count: 0 })).toBe("0 need a category");
    expect(t("uncategorized.nudge", { count: 1 })).toBe("1 needs a category");
    expect(t("uncategorized.nudge", { count: 2 })).toBe("2 need a category");
  });
});

describe("account type messages", () => {
  // AddAccountPopover labels each option as accountTypes.<value>, so a new
  // account type needs a name here or the picker shows a raw key.
  it("names every account type", () => {
    expect(Object.keys(en.accountTypes).sort()).toEqual([...ACCOUNT_TYPES].sort());
  });

  // The register reads these by value too (frequencies.<value>,
  // flags.colors.<color>, filters.presets.<key>), so each list needs a name
  // for every entry.
  it("names every schedule frequency", () => {
    expect(Object.keys(en.frequencies).sort()).toEqual(
      SCHEDULE_FREQUENCIES.map((f) => f.value).sort(),
    );
  });

  it("names every flag color", () => {
    expect(Object.keys(en.flags.colors).sort()).toEqual([...FLAG_COLORS].sort());
  });

  it("names every date range preset", () => {
    expect(Object.keys(en.filters.presets).sort()).toEqual(
      DATE_RANGE_PRESETS.map((p) => p.key).sort(),
    );
  });

  it("names every Reflect date range preset", () => {
    expect(Object.keys(en.reflect.filters.presets).sort()).toEqual([...REFLECT_PRESETS].sort());
  });

  // The budget switcher names currencies (currencies.<code>) and the new
  // budget dialog names and describes templates (templates.<id>) by these
  // keys. English must say what the data says, so the two can't drift.
  it("names every currency, in English as the currency list does", () => {
    expect(en.currencies).toEqual(
      Object.fromEntries(CURRENCY_OPTIONS.map((c) => [c.code, c.name])),
    );
  });

  it("names and describes every budget template, in English as the template data does", () => {
    expect(en.templates).toEqual(
      Object.fromEntries(
        BUDGET_TEMPLATES.map((t) => [t.id, { name: t.name, description: t.description }]),
      ),
    );
  });
});

describe("error messages", () => {
  // UserError (src/lib/userError.ts) fills in its English message without
  // ICU, so the errors namespace can only use plain {name} arguments.
  it("only use plain {name} arguments", () => {
    for (const messages of [en.errors, he.errors]) {
      const icu = Object.values(messages).filter((value) => /\{\s*\w+\s*,/.test(value));
      expect(icu).toEqual([]);
    }
  });
});

describe("file import messages", () => {
  // The import window shows a row's error as fileImport.preview.rowErrors.<code>
  // and a read error as fileImport.fileErrors.<code>; `satisfies` makes a new
  // code fail to compile here until it has a message.
  const ROW_ERRORS = { date: true, amount: true } satisfies Record<ImportRowError, true>;
  const FILE_ERRORS = { legacyXls: true, tooShort: true, unreadable: true } satisfies Record<
    ImportFileErrorCode | "unreadable",
    true
  >;

  it("explains every row error", () => {
    expect(Object.keys(en.fileImport.preview.rowErrors).sort()).toEqual(Object.keys(ROW_ERRORS).sort());
  });

  it("explains every file read error", () => {
    const { reported: _reported, ...codes } = en.fileImport.fileErrors;
    expect(Object.keys(codes).sort()).toEqual(Object.keys(FILE_ERRORS).sort());
  });

  it("counts the import button for one and for many", () => {
    const t = testTranslator("fileImport.preview");
    expect(t("importCount", { count: 1 })).toBe("Import 1 transaction");
    expect(t("importCount", { count: 3 })).toBe("Import 3 transactions");
  });
});
