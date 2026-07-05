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
  plan_version text not null default '0.5',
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

alter table public.workout_plans add column if not exists plan_version text not null default '0.5';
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
create index if not exists live_coach_sessions_user_started_idx on public.live_coach_sessions(user_id, started_at desc);
create index if not exists live_coach_events_session_idx on public.live_coach_events(session_id, occurred_at_ms);
create index if not exists analytics_events_user_created_idx on public.analytics_events(user_id, created_at desc);
create index if not exists daily_workout_sessions_user_started_idx on public.daily_workout_sessions(user_id, started_at desc);
create index if not exists rep_events_session_idx on public.rep_events(session_id, rep_number);
create index if not exists coach_events_session_idx on public.coach_events(session_id, occurred_at_ms);

alter table public.user_profiles enable row level security;
alter table public.workout_plans enable row level security;
alter table public.daily_activities enable row level security;
alter table public.workout_completions enable row level security;
alter table public.live_coach_sessions enable row level security;
alter table public.live_coach_events enable row level security;
alter table public.analytics_events enable row level security;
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
