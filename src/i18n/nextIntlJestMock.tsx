// fallow-ignore-file unused-file -- reached only through jest.config.js moduleNameMapper.
/**
 * What `next-intl` resolves to under Jest (see jest.config.js): the
 * English messages with no provider needed, so a component test renders
 * a translated component as is and reads its English text.
 */
import { Fragment, type ReactNode } from "react";
import { testTranslator } from "./testTranslator";

type RichValues = Record<string, string | number | Date | ((chunks: ReactNode) => ReactNode)>;

type TagRenderers = Record<string, (chunks: ReactNode) => ReactNode>;

/** The first `<tag>…</tag>` in `text`, or null when there is none. */
function firstTag(text: string): { before: string; name: string; inner: string; after: string } | null {
  const open = /<([A-Za-z][\w-]*)>/.exec(text);
  if (!open) return null;
  const name = open[1];
  const closeTag = `</${name}>`;
  const close = text.indexOf(closeTag, open.index);
  if (close < 0) throw new Error(`Unclosed tag <${name}> in "${text}"`);
  return {
    before: text.slice(0, open.index),
    name,
    inner: text.slice(open.index + open[0].length, close),
    after: text.slice(close + closeTag.length),
  };
}

/** Turns `<tag>…</tag>` in a formatted message into the tag's element. */
function renderTags(text: string, tags: TagRenderers): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text;
  for (let tag = firstTag(rest); tag; tag = firstTag(rest)) {
    const render = tags[tag.name];
    if (!render) throw new Error(`Unhandled tag <${tag.name}> in "${text}"`);
    nodes.push(tag.before, <Fragment key={nodes.length}>{render(renderTags(tag.inner, tags))}</Fragment>);
    rest = tag.after;
  }
  nodes.push(rest);
  return nodes.filter((node) => node !== "");
}

export function useTranslations(namespace?: string) {
  const t = testTranslator(namespace);
  return Object.assign((key: string, values?: Record<string, string | number | Date>) => t(key, values), {
    has: t.has,
    rich(key: string, values: RichValues = {}) {
      const plain: Record<string, string | number | Date> = {};
      const tags: TagRenderers = {};
      for (const [name, value] of Object.entries(values)) {
        if (typeof value === "function") tags[name] = value;
        else plain[name] = value;
      }
      return <>{renderTags(t(key, plain), tags)}</>;
    },
  });
}

export function useLocale() {
  return "en";
}

export function NextIntlClientProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
