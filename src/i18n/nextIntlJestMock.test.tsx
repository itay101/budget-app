/**
 * @jest-environment jsdom
 *
 * What components get for next-intl under Jest (#199): English text, and
 * rich messages with their tags turned into elements.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useLocale, useTranslations } from "next-intl";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  const t = useTranslations("budget");
  return (
    <p>
      {t.rich("deleteCategory.heading", { category: "Rent", bdi: (chunks) => <bdi>{chunks}</bdi> })}
      {" | "}
      {t.rich("underfunded.needed", { amount: "$5.00", count: 2, strong: (chunks) => <strong>{chunks}</strong> })}
      {" | "}
      {t("hidden.heading", { count: 3 })}
      {" | "}
      {useLocale()}
    </p>
  );
}

it("renders English text and rich tags", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(<Probe />));
  expect(container.textContent).toBe("Delete “Rent”? | $5.00 still needed across 2 categories | Hidden (3) | en");
  expect(container.querySelector("bdi")?.textContent).toBe("Rent");
  expect(container.querySelector("strong")?.textContent).toBe("$5.00");
  act(() => root.unmount());
});

it("throws on a tag the caller didn't handle", () => {
  function Bad() {
    return <>{useTranslations("budget").rich("deleteCategory.heading", { category: "Rent" })}</>;
  }
  const root = createRoot(document.createElement("div"));
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  expect(() => act(() => root.render(<Bad />))).toThrow("Unhandled tag <bdi>");
  error.mockRestore();
});
