-- Optional cloud sync for the Azapak Closed-Loop Instruction tool (Supabase / Postgres).
-- 1. Create a Supabase project. 2. Run this in the SQL editor.
-- 3. Add each user under Authentication -> Users (email + password). Use the same email on their People record in the tool.
-- 4. In the tool: Settings -> Cloud sync -> paste the Project URL and the anon (public) key. Never use the service_role key in the browser.
create table if not exists public.clt_docs (
  org        text primary key,
  state      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.clt_docs enable row level security;
-- Only signed-in users can read or write. Anonymous visitors see nothing.
create policy "clt read"   on public.clt_docs for select to authenticated using (true);
create policy "clt insert" on public.clt_docs for insert to authenticated with check (true);
create policy "clt update" on public.clt_docs for update to authenticated using (true) with check (true);
