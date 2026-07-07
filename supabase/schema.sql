create extension if not exists pgcrypto;

create table if not exists public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  profile jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  onboarding jsonb not null default '{}'::jsonb,
  fitness_goal text,
  fitness_level text,
  goals text[] not null default '{}',
  safety_flags text[] not null default '{}',
  motivation_style text not null default 'friendly coach'
);

create table if not exists public.workout_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'active',
  plan_version text not null default '2.0',
  plan jsonb not null,
  source text not null default 'supabase_edge_function'
);

create table if not exists public.daily_activities (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  activity_date date not null,
  activity_type text not null,
  category text,
  duration_minutes integer not null,
  calories integer,
  distance numeric,
  steps integer,
  start_time text,
  end_time text,
  summary text,
  raw jsonb not null default '{}'::jsonb
);

create table if not exists public.workout_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_plan_id uuid references public.workout_plans(id) on delete set null,
  completed_on date not null,
  week_number integer,
  day_number integer,
  day_id text,
  session_id text,
  plan_version text,
  status text not null default 'completed',
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.workout_adaptations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_plan_id uuid references public.workout_plans(id) on delete set null,
  session_id text not null,
  day_id text,
  target_day_id text,
  decision_id text not null,
  rule_id text not null,
  severity text not null,
  previous_plan_version text not null,
  next_plan_version text not null,
  reason_codes text[] not null default '{}',
  changed_items jsonb not null default '[]'::jsonb,
  safety_notes text[] not null default '{}',
  summary jsonb not null default '{}'::jsonb,
  explanation text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.workout_plan_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_plan_id uuid references public.workout_plans(id) on delete set null,
  previous_plan_version text not null,
  next_plan_version text not null,
  revision_number integer not null,
  session_id text not null,
  day_id text,
  target_day_id text,
  changed_items jsonb not null default '[]'::jsonb,
  revised_plan jsonb not null,
  explanation text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.pose_provider_diagnostics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_plan_id uuid references public.workout_plans(id) on delete set null,
  session_id text not null,
  provider_name text not null,
  provider_version text not null,
  platform text not null,
  status text not null,
  permission_state text not null default 'unknown',
  camera_active boolean not null default false,
  frame_count integer not null default 0,
  average_fps numeric not null default 0,
  average_latency_ms numeric not null default 0,
  max_latency_ms numeric not null default 0,
  dropped_frames integer not null default 0,
  low_confidence_frames integer not null default 0,
  stale_frames integer not null default 0,
  missing_joint_counts jsonb not null default '{}'::jsonb,
  last_failure_reason text,
  diagnostics jsonb not null default '{}'::jsonb,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.live_coach_sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_plan_id uuid references public.workout_plans(id) on delete set null,
  started_at timestamptz not null,
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null default 'setup',
  summary jsonb not null default '{}'::jsonb,
  report jsonb
);

create table if not exists public.live_coach_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id text not null references public.live_coach_sessions(id) on delete cascade,
  event_id text not null,
  type text not null,
  priority text,
  description text,
  payload jsonb,
  occurred_at_ms bigint not null,
  created_at timestamptz not null default now()
);

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.subscription_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  tier text not null default 'free',
  status text not null default 'active',
  provider text not null default 'local',
  current_period_ends_at timestamptz,
  capabilities text[] not null default '{}',
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  mode text not null default 'family',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  status text not null default 'active',
  permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table if not exists public.trainer_client_relationships (
  id uuid primary key default gen_random_uuid(),
  trainer_user_id uuid not null references auth.users(id) on delete cascade,
  client_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending',
  permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trainer_user_id, client_user_id)
);

create table if not exists public.training_programs (
  id uuid primary key default gen_random_uuid(),
  author_user_id uuid not null references auth.users(id) on delete cascade,
  visibility text not null default 'private',
  source text not null default 'custom',
  author_role text not null default 'user',
  status text not null default 'active',
  program jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.long_term_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  metric_date date not null,
  metric_type text not null,
  value numeric not null,
  unit text,
  source text not null default 'mobile',
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.wellness_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  summary_date date not null,
  nutrition jsonb not null default '{}'::jsonb,
  recovery jsonb not null default '{}'::jsonb,
  sleep jsonb not null default '{}'::jsonb,
  wearable jsonb not null default '{}'::jsonb,
  readiness_adjustment integer not null default 0,
  next_action text not null default 'train_as_planned',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, summary_date)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  entity_type text not null,
  entity_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.data_export_requests (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  export_format text not null default 'json',
  status text not null default 'requested',
  scope text[] not null default '{}',
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  download_url text,
  created_at timestamptz not null default now()
);

alter table public.workout_plans add column if not exists plan_version text not null default '2.0';
alter table public.workout_plans alter column plan_version set default '2.0';
alter table public.workout_completions add column if not exists day_id text;
alter table public.workout_completions add column if not exists session_id text;
alter table public.workout_completions add column if not exists plan_version text;

create table if not exists public.daily_workout_sessions (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  workout_plan_id uuid references public.workout_plans(id) on delete set null,
  started_at timestamptz not null,
  updated_at timestamptz not null,
  completed_at timestamptz,
  readiness_adjustment integer not null default 0,
  next_plan_action text not null
);

create table if not exists public.exercise_sets (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references public.daily_workout_sessions(id) on delete cascade,
  exercise_id text not null,
  target_reps integer not null,
  clean_reps integer not null default 0,
  partial_reps integer not null default 0,
  average_form_score integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.rep_events (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references public.daily_workout_sessions(id) on delete cascade,
  rep_number integer not null,
  clean boolean not null,
  form_score integer not null,
  faults text[] not null default '{}',
  occurred_at_ms bigint not null
);

create table if not exists public.coach_events (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references public.daily_workout_sessions(id) on delete cascade,
  event_id text not null,
  type text not null,
  message text not null,
  payload jsonb,
  occurred_at_ms bigint not null
);

create index if not exists user_profiles_user_idx on public.user_profiles(user_id);
create index if not exists workout_plans_user_status_idx on public.workout_plans(user_id, status, created_at desc);
create index if not exists daily_activities_user_date_idx on public.daily_activities(user_id, activity_date desc);
create index if not exists workout_completions_user_date_idx on public.workout_completions(user_id, completed_on desc);
create index if not exists workout_adaptations_user_created_idx on public.workout_adaptations(user_id, created_at desc);
create index if not exists workout_adaptations_session_idx on public.workout_adaptations(session_id);
create index if not exists workout_plan_revisions_user_created_idx on public.workout_plan_revisions(user_id, created_at desc);
create index if not exists workout_plan_revisions_plan_idx on public.workout_plan_revisions(workout_plan_id, revision_number);
create index if not exists pose_provider_diagnostics_user_created_idx on public.pose_provider_diagnostics(user_id, created_at desc);
create index if not exists pose_provider_diagnostics_session_idx on public.pose_provider_diagnostics(session_id);
create index if not exists live_coach_sessions_user_started_idx on public.live_coach_sessions(user_id, started_at desc);
create index if not exists live_coach_events_session_idx on public.live_coach_events(session_id, occurred_at_ms);
create index if not exists analytics_events_user_created_idx on public.analytics_events(user_id, created_at desc);
create index if not exists subscription_entitlements_user_idx on public.subscription_entitlements(user_id);
create index if not exists organizations_owner_idx on public.organizations(owner_user_id, created_at desc);
create index if not exists organization_memberships_user_idx on public.organization_memberships(user_id, status);
create index if not exists organization_memberships_org_idx on public.organization_memberships(organization_id, status);
create index if not exists trainer_client_relationships_trainer_idx on public.trainer_client_relationships(trainer_user_id, status);
create index if not exists trainer_client_relationships_client_idx on public.trainer_client_relationships(client_user_id, status);
create index if not exists training_programs_author_idx on public.training_programs(author_user_id, status, updated_at desc);
create index if not exists long_term_metrics_user_date_idx on public.long_term_metrics(user_id, metric_date desc);
create index if not exists wellness_summaries_user_date_idx on public.wellness_summaries(user_id, summary_date desc);
create index if not exists audit_logs_user_created_idx on public.audit_logs(user_id, created_at desc);
create index if not exists data_export_requests_user_requested_idx on public.data_export_requests(user_id, requested_at desc);
create index if not exists daily_workout_sessions_user_started_idx on public.daily_workout_sessions(user_id, started_at desc);
create index if not exists rep_events_session_idx on public.rep_events(session_id, rep_number);
create index if not exists coach_events_session_idx on public.coach_events(session_id, occurred_at_ms);

alter table public.user_profiles enable row level security;
alter table public.workout_plans enable row level security;
alter table public.daily_activities enable row level security;
alter table public.workout_completions enable row level security;
alter table public.workout_adaptations enable row level security;
alter table public.workout_plan_revisions enable row level security;
alter table public.pose_provider_diagnostics enable row level security;
alter table public.live_coach_sessions enable row level security;
alter table public.live_coach_events enable row level security;
alter table public.analytics_events enable row level security;
alter table public.subscription_entitlements enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.trainer_client_relationships enable row level security;
alter table public.training_programs enable row level security;
alter table public.long_term_metrics enable row level security;
alter table public.wellness_summaries enable row level security;
alter table public.audit_logs enable row level security;
alter table public.data_export_requests enable row level security;
alter table public.daily_workout_sessions enable row level security;
alter table public.exercise_sets enable row level security;
alter table public.rep_events enable row level security;
alter table public.coach_events enable row level security;

drop policy if exists "Users manage own profile" on public.user_profiles;
create policy "Users manage own profile" on public.user_profiles
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own workout plans" on public.workout_plans;
create policy "Users manage own workout plans" on public.workout_plans
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own daily activities" on public.daily_activities;
create policy "Users manage own daily activities" on public.daily_activities
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own workout completions" on public.workout_completions;
create policy "Users manage own workout completions" on public.workout_completions
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own workout adaptations" on public.workout_adaptations;
create policy "Users manage own workout adaptations" on public.workout_adaptations
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own workout plan revisions" on public.workout_plan_revisions;
create policy "Users manage own workout plan revisions" on public.workout_plan_revisions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own pose provider diagnostics" on public.pose_provider_diagnostics;
create policy "Users manage own pose provider diagnostics" on public.pose_provider_diagnostics
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own live coach sessions" on public.live_coach_sessions;
create policy "Users manage own live coach sessions" on public.live_coach_sessions
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own live coach events" on public.live_coach_events;
create policy "Users manage own live coach events" on public.live_coach_events
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own analytics events" on public.analytics_events;
create policy "Users manage own analytics events" on public.analytics_events
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own entitlements" on public.subscription_entitlements;
create policy "Users manage own entitlements" on public.subscription_entitlements
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Owners manage organizations" on public.organizations;
create policy "Owners manage organizations" on public.organizations
  for all
  to authenticated
  using ((select auth.uid()) = owner_user_id)
  with check ((select auth.uid()) = owner_user_id);

drop policy if exists "Users view own organization memberships" on public.organization_memberships;
create policy "Users view own organization memberships" on public.organization_memberships
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.organizations o
      where o.id = organization_memberships.organization_id and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists "Users manage own organization memberships" on public.organization_memberships;
create policy "Users manage own organization memberships" on public.organization_memberships
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.organizations o
      where o.id = organization_memberships.organization_id and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists "Users update own organization memberships" on public.organization_memberships;
create policy "Users update own organization memberships" on public.organization_memberships
  for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.organizations o
      where o.id = organization_memberships.organization_id and o.owner_user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.organizations o
      where o.id = organization_memberships.organization_id and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists "Trainer relationships visible to participants" on public.trainer_client_relationships;
create policy "Trainer relationships visible to participants" on public.trainer_client_relationships
  for all
  to authenticated
  using ((select auth.uid()) = trainer_user_id or (select auth.uid()) = client_user_id)
  with check ((select auth.uid()) = trainer_user_id or (select auth.uid()) = client_user_id);

drop policy if exists "Authors manage own training programs" on public.training_programs;
create policy "Authors manage own training programs" on public.training_programs
  for all
  to authenticated
  using ((select auth.uid()) = author_user_id)
  with check ((select auth.uid()) = author_user_id);

drop policy if exists "Users manage own long term metrics" on public.long_term_metrics;
create policy "Users manage own long term metrics" on public.long_term_metrics
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own wellness summaries" on public.wellness_summaries;
create policy "Users manage own wellness summaries" on public.wellness_summaries
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users read own audit logs" on public.audit_logs;
create policy "Users read own audit logs" on public.audit_logs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users create own audit logs" on public.audit_logs;
create policy "Users create own audit logs" on public.audit_logs
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own data export requests" on public.data_export_requests;
create policy "Users manage own data export requests" on public.data_export_requests
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own legacy workout sessions" on public.daily_workout_sessions;
create policy "Users manage own legacy workout sessions" on public.daily_workout_sessions
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage exercise sets through sessions" on public.exercise_sets;
create policy "Users manage exercise sets through sessions" on public.exercise_sets
  for all using (
    exists (
      select 1 from public.daily_workout_sessions s
      where s.id = exercise_sets.session_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.daily_workout_sessions s
      where s.id = exercise_sets.session_id and s.user_id = auth.uid()
    )
  );

drop policy if exists "Users manage rep events through sessions" on public.rep_events;
create policy "Users manage rep events through sessions" on public.rep_events
  for all using (
    exists (
      select 1 from public.daily_workout_sessions s
      where s.id = rep_events.session_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.daily_workout_sessions s
      where s.id = rep_events.session_id and s.user_id = auth.uid()
    )
  );

drop policy if exists "Users manage coach events through sessions" on public.coach_events;
create policy "Users manage coach events through sessions" on public.coach_events
  for all using (
    exists (
      select 1 from public.daily_workout_sessions s
      where s.id = coach_events.session_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.daily_workout_sessions s
      where s.id = coach_events.session_id and s.user_id = auth.uid()
    )
  );
