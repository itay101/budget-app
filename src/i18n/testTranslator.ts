/**
 * The English messages as a plain translator, for Jest (#199). next-intl
 * and its ICU formatter ship as ES modules that Jest doesn't load, so
 * `jest.config.js` maps `next-intl` to ./nextIntlJestMock, which reads
 * the messages through here. Lib tests use it too, to hand a translator
 * to helpers that take one.
 *
 * It understands the subset of ICU the message files use: `{name}`
 * arguments, and `plural`, `selectordinal` and `select` with `#` and
 * nested arguments in their branches. messages.test.ts checks every
 * message stays inside that subset.
 */
import en from "./messages/en.json";

type Values = Record<string, string | number | Date>;
type Messages = { [key: string]: string | Messages };

const numberFormat = new Intl.NumberFormat("en-US");

/** The index just past the `}` that closes the `{` at `open`. */
function closingBrace(message: string, open: number): number {
  let depth = 0;
  for (let i = open; i < message.length; i++) {
    if (message[i] === "{") depth++;
    else if (message[i] === "}" && --depth === 0) return i + 1;
  }
  throw new Error(`Unclosed "{" in message: ${message}`);
}

/** `=0 {none} one {# item} other {# items}` → its selectors and bodies. */
function branches(body: string): Map<string, string> {
  const result = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf("{", i);
    if (open < 0) break;
    const selector = body.slice(i, open).trim();
    const close = closingBrace(body, open);
    result.set(selector, body.slice(open + 1, close - 1));
    i = close;
  }
  return result;
}

function formatArgument(inner: string, values: Values, pound: string | null): string {
  const [rawName, rawKind, ...rest] = inner.split(",");
  const name = rawName.trim();
  const value = values[name];
  if (value === undefined) throw new Error(`Missing value for "${name}"`);
  if (rawKind === undefined) return value instanceof Date ? value.toISOString() : String(value);
  const kind = rawKind.trim();
  const options = branches(rest.join(","));
  if (kind === "select") return formatMessage(pick(options, [String(value)]), values, pound);
  const pluralType = PLURAL_TYPES[kind];
  if (!pluralType) throw new Error(`Unsupported ICU argument type "${kind}"`);
  const n = Number(value);
  const rule = new Intl.PluralRules("en-US", { type: pluralType }).select(n);
  return formatMessage(pick(options, [`=${n}`, rule]), values, numberFormat.format(n));
}

const PLURAL_TYPES: Record<string, Intl.PluralRuleType | undefined> = {
  plural: "cardinal",
  selectordinal: "ordinal",
};

/** The first branch matching a selector, else `other`. */
function pick(options: Map<string, string>, selectors: string[]): string {
  for (const selector of [...selectors, "other"]) {
    const body = options.get(selector);
    if (body !== undefined) return body;
  }
  return "";
}

/** Formats an ICU message in English. */
function formatMessage(message: string, values: Values = {}, pound: string | null = null): string {
  let out = "";
  let i = 0;
  while (i < message.length) {
    const ch = message[i];
    if (ch === "{") {
      const close = closingBrace(message, i);
      out += formatArgument(message.slice(i + 1, close - 1), values, pound);
      i = close;
    } else {
      out += ch === "#" && pound !== null ? pound : ch;
      i++;
    }
  }
  return out;
}

function lookup(namespace: string | undefined, key: string): string {
  const path = [...(namespace ? namespace.split(".") : []), ...key.split(".")];
  let node: string | Messages = en as Messages;
  for (const part of path) {
    if (typeof node === "string" || !(part in node)) throw new Error(`Missing message "${path.join(".")}"`);
    node = node[part];
  }
  if (typeof node !== "string") throw new Error(`"${path.join(".")}" is not a message`);
  return node;
}

export type TestTranslator = ((key: string, values?: Values) => string) & {
  /** Whether `key` names a message, like next-intl's `t.has`. */
  has: (key: string) => boolean;
};

const cache = new Map<string, TestTranslator>();

/** A translator over the English messages, like `useTranslations(namespace)`. */
export function testTranslator(namespace?: string): TestTranslator {
  const cacheKey = namespace ?? "";
  let t = cache.get(cacheKey);
  if (!t) {
    t = Object.assign((key: string, values?: Values) => formatMessage(lookup(namespace, key), values), {
      has: (key: string) => {
        try {
          lookup(namespace, key);
          return true;
        } catch {
          return false;
        }
      },
    });
    cache.set(cacheKey, t);
  }
  return t;
}
