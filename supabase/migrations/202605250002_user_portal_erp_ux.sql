alter table public.user_profiles
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

create index if not exists user_profiles_auth_user_id_idx
  on public.user_profiles(auth_user_id);

create table if not exists public.store_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.user_profiles(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  type text not null default 'info' check (type in ('info', 'success', 'warning', 'error')),
  title text not null,
  message text,
  action_label text,
  action_url text,
  category text not null default 'profile',
  read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.user_profiles(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  company text,
  location text,
  work_mode text,
  salary text,
  description text,
  apply_url text,
  tags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  featured boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_jobs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  job_id uuid not null references public.job_posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(profile_id, job_id)
);

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  job_id uuid not null references public.job_posts(id) on delete cascade,
  resume_id uuid references public.user_resumes(id) on delete set null,
  status text not null default 'started' check (status in ('started', 'applied', 'viewed', 'rejected', 'hired')),
  cover_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(profile_id, job_id)
);

alter table public.store_settings enable row level security;
alter table public.user_notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.job_posts enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.job_applications enable row level security;

create index if not exists store_settings_key_idx on public.store_settings(key);
create index if not exists user_notifications_profile_idx on public.user_notifications(profile_id, read, created_at desc);
create index if not exists user_notifications_auth_user_idx on public.user_notifications(auth_user_id, read, created_at desc);
create index if not exists push_subscriptions_profile_idx on public.push_subscriptions(profile_id);
create index if not exists job_posts_status_featured_idx on public.job_posts(status, featured desc, published_at desc);
create index if not exists saved_jobs_profile_idx on public.saved_jobs(profile_id, created_at desc);
create index if not exists job_applications_profile_idx on public.job_applications(profile_id, created_at desc);

drop policy if exists "public read portal settings" on public.store_settings;
create policy "public read portal settings"
  on public.store_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "public read published jobs" on public.job_posts;
create policy "public read published jobs"
  on public.job_posts for select
  to anon, authenticated
  using (status = 'published');

drop policy if exists "users read own notifications" on public.user_notifications;
create policy "users read own notifications"
  on public.user_notifications for select
  to authenticated
  using (
    auth_user_id = auth.uid()
    or exists (
      select 1 from public.user_profiles p
      where p.id = user_notifications.profile_id
        and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "users read own saved jobs" on public.saved_jobs;
create policy "users read own saved jobs"
  on public.saved_jobs for select
  to authenticated
  using (
    exists (
      select 1 from public.user_profiles p
      where p.id = saved_jobs.profile_id
        and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "users read own applications" on public.job_applications;
create policy "users read own applications"
  on public.job_applications for select
  to authenticated
  using (
    exists (
      select 1 from public.user_profiles p
      where p.id = job_applications.profile_id
        and p.auth_user_id = auth.uid()
    )
  );

grant select on public.store_settings to anon, authenticated;
grant select on public.job_posts to anon, authenticated;
grant all on public.store_settings to service_role;
grant all on public.user_notifications to service_role;
grant all on public.push_subscriptions to service_role;
grant all on public.job_posts to service_role;
grant all on public.saved_jobs to service_role;
grant all on public.job_applications to service_role;

insert into public.store_settings(key, value) values
  ('store_name', 'Vel Curriculo'),
  ('theme.primary_color', '#0056d6'),
  ('theme.bg_color', '#07152f'),
  ('theme.card_bg_color', '#111827'),
  ('theme.text_color', '#ffffff'),
  ('theme.font_family', 'Poppins, sans-serif'),
  ('theme.heading_font', 'Poppins, sans-serif'),
  ('theme.btn_radius', '14'),
  ('theme.card_radius', '24'),
  ('theme.card_shadow', 'true'),
  ('navbar.default_tab', 'curriculos'),
  ('navbar.show_labels', 'true'),
  ('navbar.active_color', '#4da3ff'),
  ('navbar.tab_order', '["curriculos","site","vagas","notificacoes","perfil"]'),
  ('navbar.tab_curriculos_visible', 'true'),
  ('navbar.tab_site_visible', 'true'),
  ('navbar.tab_vagas_visible', 'true'),
  ('navbar.tab_notificacoes_visible', 'true'),
  ('navbar.tab_perfil_visible', 'true'),
  ('navbar.tab_curriculos_label', 'Curriculos'),
  ('navbar.tab_site_label', 'Site'),
  ('navbar.tab_vagas_label', 'Vagas'),
  ('navbar.tab_notificacoes_label', 'Avisos'),
  ('navbar.tab_perfil_label', 'Perfil'),
  ('loading.enabled', 'true'),
  ('loading.title', 'Vel Curriculo'),
  ('loading.subtitle', 'Preparando seu painel profissional'),
  ('hero.title', 'Seu painel profissional'),
  ('hero.subtitle', 'Curriculos, site publico, vagas e notificacoes em uma experiencia de app.'),
  ('hero.badge', 'Area do usuario'),
  ('curriculos.empty_title', 'Nenhum curriculo pago'),
  ('curriculos.empty_body', 'Quando uma compra for aprovada, seus curriculos aparecem aqui.'),
  ('site.empty_title', 'Site publico'),
  ('site.empty_body', 'Publique uma pagina profissional a partir do seu curriculo.'),
  ('vagas.empty_title', 'Vagas chegando'),
  ('vagas.empty_body', 'Este modulo fica preparado para oportunidades e candidaturas.'),
  ('notificacoes.empty_title', 'Sem notificacoes'),
  ('notificacoes.empty_body', 'Alertas sobre curriculos, sites e vagas vao aparecer aqui.'),
  ('profile.title', 'Meu Perfil'),
  ('pwa_store_name', 'Vel Curriculo'),
  ('pwa_store_short_name', 'Vel'),
  ('pwa_store_description', 'Crie curriculos, publique seu site profissional e acompanhe vagas.'),
  ('pwa_store_start_url', '/#/portal'),
  ('pwa_store_theme_color', '#0056d6'),
  ('pwa_store_bg_color', '#07152f'),
  ('pwa_store_display', 'standalone'),
  ('pwa_store_orientation', 'portrait-primary'),
  ('pwa_store_categories', 'business,productivity'),
  ('pwa.install_prompt_enabled', 'true'),
  ('announcement.enabled', 'false'),
  ('announcement.text', ''),
  ('announcement.type', 'info'),
  ('announcement.dismissible', 'true'),
  ('footer.text', 'Vel Curriculo'),
  ('branding.show_powered_by', 'false'),
  ('seo.title', 'Vel Curriculo | Painel profissional'),
  ('seo.description', 'Gerencie curriculos, site publico e oportunidades em um painel profissional.')
on conflict (key) do nothing;
