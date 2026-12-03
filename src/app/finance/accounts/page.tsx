import { FinanceAccountCategoryManager } from "@/components/finance/finance-account-category-manager";
import { FinanceWorkspace } from "@/components/finance/finance-workspace";
import { getFinancePageContext, jakartaToday, logFinanceDatabaseError } from "@/lib/finance";

type Params = Record<string, string | string[] | undefined>;
type Account = {
  id: string;
  name: string;
  account_type: string;
  masked_identifier: string | null;
  currency: string;
  opening_balance: string;
  opening_balance_date: string;
  current_balance: string;
  status: string;
  description: string;
};
type Category = { id: string; name: string; category_type: string; description: string; status: string };

export default async function AccountsCategoriesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([
    getFinancePageContext(["finance.account.read", "finance.account.manage"]),
    searchParams,
  ]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace
      context={context}
      title="Accounts & Categories"
      section="Studio Finance / Accounts & Categories"
      description="Kelola akun keuangan dan kategori transaksi BABE AGENCY dalam satu tempat."
    />;
  }

  const [accountResult, accountDescriptionsResult, categoryResult] = await Promise.all([
    context.supabase.from("finance_account_balances")
      .select("id,name,account_type,masked_identifier,currency,opening_balance,opening_balance_date,current_balance,status")
      .order("name"),
    context.supabase.from("finance_accounts").select("id,description"),
    context.supabase.from("finance_categories")
      .select("id,name,category_type,description,status")
      .order("category_type").order("name"),
  ]);
  const accountError = Boolean(accountResult.error || accountDescriptionsResult.error);
  const categoryError = Boolean(categoryResult.error);
  if (accountResult.error) logFinanceDatabaseError("finance_accounts_balances", accountResult.error);
  if (accountDescriptionsResult.error) logFinanceDatabaseError("finance_accounts_descriptions", accountDescriptionsResult.error);
  if (categoryResult.error) logFinanceDatabaseError("finance_categories", categoryResult.error);

  const descriptions = new Map((accountDescriptionsResult.data ?? []).map((account) => [account.id, account.description]));
  const accounts = (accountResult.data ?? []).map((account) => ({
    ...account,
    description: descriptions.get(account.id) ?? "",
  })) as Account[];
  const categories = (categoryResult.data ?? []) as Category[];
  const errorParam = params.error;
  const message = typeof errorParam === "string" ? errorParam : Array.isArray(errorParam) ? errorParam[0] ?? null : null;

  return <FinanceWorkspace
    context={context}
    title="Accounts & Categories"
    section="Studio Finance / Accounts & Categories"
    description="Kelola akun keuangan dan kategori transaksi BABE AGENCY dalam satu tempat."
    hidePageHeading
  >
    <FinanceAccountCategoryManager
      accounts={accounts}
      categories={categories}
      canManage={context.permissions.includes("finance.account.manage")}
      accountError={accountError}
      categoryError={categoryError}
      initialTab={params.tab === "categories" ? "categories" : "accounts"}
      saved={params.saved === "1"}
      errorMessage={message}
      today={jakartaToday()}
    />
  </FinanceWorkspace>;
}
