/**
 * The groups the Statement Tool sorts spending into (#343, plan #336): a
 * fixed list, so the AI answers with one of a known set and the next slice
 * (#344) can map each group onto the closest template's categories. Ids are
 * stable; labels are the UI's, in each language.
 */
export const SPENDING_GROUP_IDS = [
  "housing",
  "utilities",
  "groceries",
  "dining",
  "transport",
  "health",
  "insurance",
  "kids",
  "shopping",
  "subscriptions",
  "leisure",
  "travel",
  "gifts",
  "pets",
  "fees",
  "cash",
  "other",
  "notSpending",
] as const;

export type SpendingGroupId = (typeof SPENDING_GROUP_IDS)[number];

/**
 * What each group holds, for the AI's instructions. English only: it's the
 * model's prompt, not UI text.
 */
export const SPENDING_GROUP_HINTS: Record<SpendingGroupId, string> = {
  housing: "rent, mortgage, building or HOA fees (vaad bayit), property tax (arnona)",
  utilities: "electricity, water, gas, phone, internet, TV",
  groceries: "supermarkets, grocery stores, markets, pharmacies' everyday goods",
  dining: "restaurants, cafes, takeaway, food delivery",
  transport: "fuel, parking, public transport, taxis, car repairs, tolls, car leasing",
  health: "doctors, dentists, pharmacies, health funds (kupat holim), therapy",
  insurance: "life, health, car, home and other insurance premiums",
  kids: "schools, kindergartens, after-school activities, babysitting, tuition",
  shopping: "clothing, electronics, home goods, online shops, department stores",
  subscriptions: "streaming, software, apps, memberships, gyms",
  leisure: "cinema, shows, hobbies, sports, books, games",
  travel: "flights, hotels, holiday rentals, travel agencies",
  gifts: "gifts, donations, charity",
  pets: "vets, pet food and supplies",
  fees: "bank fees, card fees, interest, commissions",
  cash: "cash withdrawals from ATMs",
  other: "anything that fits no other group, or a payee that can't be told",
  notSpending:
    "not spending: transfers between the person's own accounts, savings, investments, loan principal, tax refunds",
};

/** Whether `value` is a known group id. */
export function isSpendingGroupId(value: unknown): value is SpendingGroupId {
  return typeof value === "string" && (SPENDING_GROUP_IDS as readonly string[]).includes(value);
}
