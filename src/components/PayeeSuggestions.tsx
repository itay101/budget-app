import { useTranslations } from "next-intl";
import { transferPayeeName } from "@/lib/transfers";

/**
 * The payee picker's `<datalist>`: every payee, then the other open
 * accounts as "Transfer: <account>" choices (#138). Shared by the
 * transactions list and the Scheduled section (#243). `excludeAccountId`
 * leaves out the register's own account, which can't transfer to itself.
 */
export function PayeeSuggestions({
  id,
  payeeNames,
  transferAccounts,
  excludeAccountId,
}: {
  id: string;
  payeeNames: string[];
  transferAccounts: { id: string; name: string }[];
  excludeAccountId?: string;
}) {
  const t = useTranslations("splits");
  return (
    <datalist id={id}>
      {payeeNames.map((name) => (
        <option key={name} value={name} />
      ))}
      {transferAccounts
        .filter((a) => a.id !== excludeAccountId)
        .map((a) => (
          <option key={`transfer-${a.id}`} value={transferPayeeName(a.name)} label={t("transferTo", { account: a.name })} />
        ))}
    </datalist>
  );
}
