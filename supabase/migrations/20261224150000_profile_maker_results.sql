-- 프로필 만들기 results (지영 2026-12-24): what was written in and what 훅ai wrote, kept so the copy can be reviewed
-- and improved.  A visitor without an account is kept with no user, address or other trace of who it was.
create table if not exists public.creator_profile_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  input jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists creator_profile_results_created_idx on public.creator_profile_results (created_at desc);
create index if not exists creator_profile_results_user_idx on public.creator_profile_results (user_id, created_at desc);
alter table public.creator_profile_results enable row level security;
revoke all on public.creator_profile_results from anon, authenticated;
grant all on public.creator_profile_results to service_role;
