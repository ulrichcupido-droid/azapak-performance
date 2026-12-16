-- Azapak Closed-Loop Instruction tool — cloud database (Supabase project "azapak-performance", region eu-central-1).
-- Already applied to the live project. Kept here so the set-up can be reviewed or rebuilt.
-- Access model: only people on public.clt_members who have CLAIMED their place (email + PIN from the administrator) can read or write.
-- The very first person to set up becomes the administrator. Anonymous visitors can read nothing.

create table if not exists public.clt_docs (
  org        text primary key,
  state      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.clt_docs enable row level security;
revoke all on public.clt_docs from anon;

create table if not exists public.clt_members (
  email       text primary key check (email = lower(email)),
  role        text not null default 'employee' check (role in ('admin','supervisor','employee')),
  join_hash   text,                       -- sha256(lower(email) || ':' || PIN), set by the administrator
  claimed_at  timestamptz,                -- set when the person proves the PIN once
  claim_fails int not null default 0,     -- locks after 5 wrong PINs
  added_at    timestamptz not null default now()
);
alter table public.clt_members enable row level security;
revoke all on public.clt_members from anon;

-- helpers live in a schema that is NOT exposed through the API
create schema if not exists clt_private;
revoke all on schema clt_private from public, anon;
grant usage on schema clt_private to authenticated;
create or replace function clt_private.my_email() returns text language sql stable set search_path = '' as $$ select lower(coalesce(auth.jwt()->>'email','')) $$;
create or replace function clt_private.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.clt_members m where m.email = clt_private.my_email() and m.claimed_at is not null) $$;
create or replace function clt_private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.clt_members m where m.email = clt_private.my_email() and m.role = 'admin' and m.claimed_at is not null) $$;
create or replace function clt_private.no_members() returns boolean language sql stable security definer set search_path = '' as $$
  select not exists(select 1 from public.clt_members) $$;
revoke all on all functions in schema clt_private from public, anon;
grant execute on all functions in schema clt_private to authenticated;

create policy "members read"   on public.clt_members for select to authenticated using (email = clt_private.my_email() or clt_private.is_admin());
create policy "members insert" on public.clt_members for insert to authenticated
  with check (clt_private.is_admin() or (clt_private.no_members() and email = clt_private.my_email() and role = 'admin' and claimed_at is not null));
create policy "members update" on public.clt_members for update to authenticated using (clt_private.is_admin()) with check (clt_private.is_admin());
create policy "members delete" on public.clt_members for delete to authenticated using (clt_private.is_admin() and email <> clt_private.my_email());

create policy "clt read"   on public.clt_docs for select to authenticated using (clt_private.is_member());
create policy "clt insert" on public.clt_docs for insert to authenticated with check (clt_private.is_member());
create policy "clt update" on public.clt_docs for update to authenticated using (clt_private.is_member()) with check (clt_private.is_member());

-- one-time claim with the administrator's PIN (5 attempts)
create or replace function public.clt_claim(pin text) returns boolean language plpgsql security definer set search_path = '' as $$
declare e text := clt_private.my_email(); m public.clt_members%rowtype;
begin
  if e = '' or pin is null then return false; end if;
  select * into m from public.clt_members where email = e for update;
  if not found then return false; end if;
  if m.claimed_at is not null then return true; end if;
  if m.claim_fails >= 5 then raise exception 'Too many wrong PINs. Ask the administrator to set a new PIN.'; end if;
  if m.join_hash = encode(sha256(convert_to(e || ':' || pin, 'UTF8')), 'hex') then
    update public.clt_members set claimed_at = now(), claim_fails = 0 where email = e; return true;
  end if;
  update public.clt_members set claim_fails = claim_fails + 1 where email = e; return false;
end $$;
revoke all on function public.clt_claim(text) from public, anon;
grant execute on function public.clt_claim(text) to authenticated;
