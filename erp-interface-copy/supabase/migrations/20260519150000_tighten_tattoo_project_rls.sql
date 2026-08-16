-- Tighten project access after introducing the client portal view.
-- Staff can manage all projects; clients can read only their own projects.

drop policy if exists authenticated_manage_tattoo_projects on public.tattoo_projects;
drop policy if exists authenticated_manage_tattoo_project_sessions on public.tattoo_project_sessions;
drop policy if exists authenticated_manage_tattoo_project_payments on public.tattoo_project_payments;
drop policy if exists authenticated_manage_tattoo_project_adjustments on public.tattoo_project_adjustments;

create policy tattoo_projects_staff_manage
  on public.tattoo_projects
  for all
  to authenticated
  using (public.is_staff() or public.is_staff_user())
  with check (public.is_staff() or public.is_staff_user());

create policy tattoo_projects_client_select
  on public.tattoo_projects
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.clients c
      where c.id = tattoo_projects."clientId"
        and c."authUserId" = auth.uid()::text
    )
  );

create policy tattoo_project_sessions_staff_manage
  on public.tattoo_project_sessions
  for all
  to authenticated
  using (public.is_staff() or public.is_staff_user())
  with check (public.is_staff() or public.is_staff_user());

create policy tattoo_project_sessions_client_select
  on public.tattoo_project_sessions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tattoo_projects p
      join public.clients c on c.id = p."clientId"
      where p.id = tattoo_project_sessions."projectId"
        and c."authUserId" = auth.uid()::text
    )
  );

create policy tattoo_project_payments_staff_manage
  on public.tattoo_project_payments
  for all
  to authenticated
  using (public.is_staff() or public.is_staff_user())
  with check (public.is_staff() or public.is_staff_user());

create policy tattoo_project_payments_client_select
  on public.tattoo_project_payments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tattoo_projects p
      join public.clients c on c.id = p."clientId"
      where p.id = tattoo_project_payments."projectId"
        and c."authUserId" = auth.uid()::text
    )
  );

create policy tattoo_project_adjustments_staff_manage
  on public.tattoo_project_adjustments
  for all
  to authenticated
  using (public.is_staff() or public.is_staff_user())
  with check (public.is_staff() or public.is_staff_user());

create policy tattoo_project_adjustments_client_select
  on public.tattoo_project_adjustments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.tattoo_projects p
      join public.clients c on c.id = p."clientId"
      where p.id = tattoo_project_adjustments."projectId"
        and c."authUserId" = auth.uid()::text
    )
  );
