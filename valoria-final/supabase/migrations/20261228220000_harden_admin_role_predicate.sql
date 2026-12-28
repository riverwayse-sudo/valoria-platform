-- Restore the admin predicate as a narrowly scoped, RLS-safe helper.
-- The function reads only the caller's own JWT subject and returns a boolean;
-- it never exposes admin_users rows or accepts a caller-supplied user identifier.
create or replace function public.is_valoria_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.admin_users
    where id = auth.uid()
  );
$function$;

-- The function owner is postgres (verified in the live catalog), so the
-- SECURITY DEFINER body can read admin_users without granting table access.
-- Explicitly restrict invocation to API roles that evaluate existing RLS
-- policies. PUBLIC is revoked to avoid implicit execution by future roles.
revoke all on function public.is_valoria_admin() from public;
grant execute on function public.is_valoria_admin() to anon, authenticated, service_role;
