import en from "@/i18n/messages/en.json";
import he from "@/i18n/messages/he.json";

type Messages = { [key: string]: string | Messages };

/** Every string in a messages file, by its dotted key. */
function flatten(messages: Messages, prefix = ""): Record<string, string> {
  return Object.entries(messages).reduce<Record<string, string>>((out, [key, value]) => {
    if (typeof value === "string") return { ...out, [`${prefix}${key}`]: value };
    return { ...out, ...flatten(value, `${prefix}${key}.`) };
  }, {});
}

function placeholders(messages: Messages): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(flatten(messages)).map(([key, value]) => [
      key,
      [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(),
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

  it("has no empty strings", () => {
    for (const messages of [en, he]) {
      const empty = Object.entries(flatten(messages)).filter(([, value]) => value.trim() === "");
      expect(empty).toEqual([]);
    }
  });
});
