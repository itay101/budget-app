-- delete_transfer_counterpart() was the one function in public without a
-- fixed search_path (Supabase security advisor: function_search_path_mutable).
-- A function that resolves table names through the caller's search_path can
-- be steered to another schema's objects. Pin it to public, the schema its
-- unqualified "Transaction" and "Account" names live in, like
-- prevent_orphaning_owned_budgets in 20261027120000.
ALTER FUNCTION public.delete_transfer_counterpart() SET search_path = public;
