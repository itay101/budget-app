import { monthsUntil, payoffMonth, paymentToPayOffIn, simulatePayoff } from "./loanPayoff";

const mortgage = { owed: 250_000_000, interestRate: 4250 };

describe("simulatePayoff (ADR 0053)", () => {
  it("counts the months and interest to pay a loan off, escrow left out of the payment", () => {
    expect(simulatePayoff({ ...mortgage, payment: 1_800_000, escrow: 300_000 })).toEqual({
      paidOff: true,
      months: 253,
      totalInterest: 128_574_560,
    });
  });

  it("shows what a one-time extra payment saves", () => {
    const base = simulatePayoff({ ...mortgage, payment: 1_800_000, escrow: 300_000 });
    const extra = simulatePayoff({ ...mortgage, payment: 1_800_000, escrow: 300_000, extra: 10_000_000 });
    expect(extra).toEqual({ paidOff: true, months: 237, totalInterest: 114_803_120 });
    if (base.paidOff && extra.paidOff) {
      expect(base.totalInterest - extra.totalInterest).toBe(13_771_440);
      expect(base.months - extra.months).toBe(16);
    }
  });

  it("is never paid off when the payment doesn't cover the monthly interest", () => {
    expect(simulatePayoff({ ...mortgage, payment: 885_420 })).toEqual({ paidOff: false });
    expect(simulatePayoff({ ...mortgage, payment: 1_000_000, escrow: 300_000 })).toEqual({ paidOff: false });
  });

  it("pays an interest-free loan off in owed over payment months, and an extra over the balance at once", () => {
    expect(simulatePayoff({ owed: 12_000_000, interestRate: 0, payment: 1_000_000 })).toEqual({
      paidOff: true,
      months: 12,
      totalInterest: 0,
    });
    expect(simulatePayoff({ owed: 5_000, interestRate: 4250, payment: 1_000, extra: 10_000 })).toEqual({
      paidOff: true,
      months: 0,
      totalInterest: 0,
    });
  });
});

describe("paymentToPayOffIn", () => {
  it("finds the standard payment for a 30-year mortgage, with escrow added back", () => {
    expect(paymentToPayOffIn({ ...mortgage, months: 360 })).toBe(1_229_850);
    expect(paymentToPayOffIn({ ...mortgage, months: 360, escrow: 300_000 })).toBe(1_529_850);
  });

  it("splits an interest-free loan evenly, and the payment it gives does pay off in time", () => {
    expect(paymentToPayOffIn({ owed: 12_000_000, interestRate: 0, months: 12 })).toBe(1_000_000);
    const payment = paymentToPayOffIn({ owed: 20_000_000, interestRate: 6000, months: 60 });
    const result = simulatePayoff({ owed: 20_000_000, interestRate: 6000, payment });
    expect(result.paidOff && result.months).toBe(60);
  });
});

describe("payoff months", () => {
  it("counts this month's payment as the first", () => {
    expect(payoffMonth(new Date("2027-01-01"), 1)).toEqual(new Date("2027-01-01"));
    expect(payoffMonth(new Date("2027-01-01"), 253)).toEqual(new Date("2048-01-01"));
    expect(monthsUntil(new Date("2027-01-01"), new Date("2027-12-01"))).toBe(12);
    expect(monthsUntil(new Date("2027-01-01"), new Date("2026-12-01"))).toBe(0);
  });
});
