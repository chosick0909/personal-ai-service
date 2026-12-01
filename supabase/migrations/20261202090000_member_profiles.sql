-- 회원 이름·전화번호: a member's real name and phone number, asked once right after sign-in (a Google sign-up has no
-- form of its own, and the name a Google profile carries is often not a real one). Only the server reads and writes
-- this table. The server treats a missing table as "nothing to ask", so it may be deployed before or after this.
create table if not exists public.member_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  phone text not null,
  consent_version text not null,
  consented_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.member_profiles enable row level security;
grant all on public.member_profiles to service_role;
