/**
 * Amount has no client state, so a static render is enough to check how
 * each kind of figure reads.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { Amount, ZERO_AMOUNT } from "@/components/reflect/ReportParts";

describe("Amount", () => {
  it("reads a zero quietly", () => {
    expect(renderToStaticMarkup(<Amount value={0} currency="USD" />)).toContain(`class="${ZERO_AMOUNT}"`);
  });

  it("shows a negative in green", () => {
    expect(renderToStaticMarkup(<Amount value={-1_500} currency="USD" />)).toContain('class="text-success"');
  });

  it("leaves a positive amount plain", () => {
    const html = renderToStaticMarkup(<Amount value={12_340} currency="USD" />);
    expect(html).not.toContain("class=");
    expect(html).toContain("$12.34");
  });
});
