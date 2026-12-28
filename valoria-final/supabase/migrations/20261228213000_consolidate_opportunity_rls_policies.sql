-- Consolidate overlapping permissive policies without broadening access.
-- Preserve public opportunity visibility, professional ownership, employer ownership,
-- and Valoria-admin access while reducing duplicate policy evaluation for authenticated users.

-- opportunities:
-- Fold employer ownership into the existing public SELECT policy before removing
-- the employer ALL policy. This preserves employer_id-based visibility for private
-- and unpublished opportunities even when the employer did not create the row.
drop policy if exists opportunities_public_read on public.opportunities;
create policy opportunities_public_read
  on public.opportunities for select to public
  using (
    (
      status = 'published'
      and (closing_at is null or closing_at > now())
      and access_level = 'public'
    )
    or employer_id = (select auth.uid())
    or created_by = (select auth.uid())
    or is_valoria_admin()
  );

-- Replace the ALL policy with write-only policies so authenticated SELECT is evaluated once.
drop policy if exists employer_opportunity_owner on public.opportunities;

create policy employer_opportunity_insert
  on public.opportunities for insert to authenticated
  with check (
    employer_id = (select auth.uid())
    or created_by = (select auth.uid())
    or is_valoria_admin()
  );

create policy employer_opportunity_update
  on public.opportunities for update to authenticated
  using (
    employer_id = (select auth.uid())
    or created_by = (select auth.uid())
    or is_valoria_admin()
  )
  with check (
    employer_id = (select auth.uid())
    or created_by = (select auth.uid())
    or is_valoria_admin()
  );

create policy employer_opportunity_delete
  on public.opportunities for delete to authenticated
  using (
    employer_id = (select auth.uid())
    or created_by = (select auth.uid())
    or is_valoria_admin()
  );

-- opportunity_applications:
-- Fold employer read/update access into the owner policies. Keep INSERT and DELETE
-- restricted to the existing professional/admin predicate.
drop policy if exists opportunity_application_owner on public.opportunity_applications;
drop policy if exists opportunity_application_employer_read on public.opportunity_applications;
drop policy if exists opportunity_application_employer_update on public.opportunity_applications;

create policy opportunity_application_select
  on public.opportunity_applications for select to public
  using (
    professional_id = (select auth.uid())
    or is_valoria_admin()
    or exists (
      select 1
      from public.opportunities o
      where o.id = opportunity_applications.opportunity_id
        and (
          o.employer_id = (select auth.uid())
          or o.created_by = (select auth.uid())
        )
    )
  );

create policy opportunity_application_insert
  on public.opportunity_applications for insert to public
  with check (
    professional_id = (select auth.uid())
    or is_valoria_admin()
  );

create policy opportunity_application_update
  on public.opportunity_applications for update to public
  using (
    professional_id = (select auth.uid())
    or is_valoria_admin()
    or exists (
      select 1
      from public.opportunities o
      where o.id = opportunity_applications.opportunity_id
        and (
          o.employer_id = (select auth.uid())
          or o.created_by = (select auth.uid())
        )
    )
  )
  with check (
    professional_id = (select auth.uid())
    or is_valoria_admin()
    or exists (
      select 1
      from public.opportunities o
      where o.id = opportunity_applications.opportunity_id
        and (
          o.employer_id = (select auth.uid())
          or o.created_by = (select auth.uid())
        )
    )
  );

create policy opportunity_application_delete
  on public.opportunity_applications for delete to public
  using (
    professional_id = (select auth.uid())
    or is_valoria_admin()
  );

-- opportunity_invites:
-- Combine employer and professional SELECT visibility into one predicate.
drop policy if exists opportunity_invites_employer_read on public.opportunity_invites;
drop policy if exists opportunity_invites_professional_read on public.opportunity_invites;

create policy opportunity_invites_select
  on public.opportunity_invites for select to authenticated
  using (
    professional_id = (select auth.uid())
    or is_valoria_admin()
    or exists (
      select 1
      from public.opportunities o
      where o.id = opportunity_invites.opportunity_id
        and (
          o.created_by = (select auth.uid())
          or o.employer_id = (select auth.uid())
        )
    )
  );

-- Keep the existing professional/admin UPDATE policy unchanged.
