-- Initial schema for Supa Todo Dashboard.
-- Materialized from plan.md §1.1 (complete PostgreSQL DDL) so the schema ships
-- as an ordered migration instead of living only in documentation (DOC-001).
--
-- SEC-002: every trigger function pins `search_path`. `handle_new_user()` is
-- SECURITY DEFINER and is therefore the critical one; the remaining plpgsql
-- functions are pinned as defense in depth. All references inside function
-- bodies are schema-qualified (pg_catalog functions such as `timezone()`,
-- `now()`, and `coalesce()` remain resolvable with a pinned empty path).

-- Extensions
create extension if not exists "uuid-ossp";

-- Enums
create type priority_level as enum ('low', 'medium', 'high', 'urgent');

-- Profiles Table
create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text not null,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

-- Categories Table
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  name text not null,
  color_hex text not null default '#64748b',
  created_at timestamptz not null default timezone('utc'::text, now()),
  constraint uq_categories_user_name unique (user_id, name)
);

-- Todos Table
create table public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  category_id uuid references public.categories(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0),
  description text,
  priority priority_level not null default 'medium',
  is_completed boolean not null default false,
  completed_at timestamptz,
  due_date timestamptz,
  position integer not null default 0,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

-- Indexes
create index idx_todos_user_id on public.todos(user_id);
create index idx_todos_user_status on public.todos(user_id, is_completed);
create index idx_todos_user_due_date on public.todos(user_id, due_date);
create index idx_todos_position on public.todos(user_id, position asc);
create index idx_categories_user_id on public.categories(user_id);

-- Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.todos enable row level security;

-- Profiles Policies
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id);

-- Categories Policies
create policy "categories_select_own" on public.categories for select using (auth.uid() = user_id);
create policy "categories_insert_own" on public.categories for insert with check (auth.uid() = user_id);
create policy "categories_update_own" on public.categories for update using (auth.uid() = user_id);
create policy "categories_delete_own" on public.categories for delete using (auth.uid() = user_id);

-- Todos Policies
create policy "todos_select_own" on public.todos for select using (auth.uid() = user_id);
create policy "todos_insert_own" on public.todos for insert with check (auth.uid() = user_id);
create policy "todos_update_own" on public.todos for update using (auth.uid() = user_id);
create policy "todos_delete_own" on public.todos for delete using (auth.uid() = user_id);

-- Trigger Function: Auto-populate Profile on Auth User Signup
-- (SEC-002: search_path pinned on this SECURITY DEFINER function.)
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url'
  );
  return new;
end;
$$ language plpgsql security definer set search_path = '';

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Trigger Function: Auto-update updated_at Timestamp
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$ language plpgsql set search_path = '';

create trigger on_todos_updated_at before update on public.todos for each row execute procedure public.handle_updated_at();
create trigger on_profiles_updated_at before update on public.profiles for each row execute procedure public.handle_updated_at();

-- Trigger Function: Server-side completed_at Management
create or replace function public.handle_todo_completion()
returns trigger as $$
begin
  if new.is_completed = true and (old.is_completed is null or old.is_completed = false) then
    new.completed_at = timezone('utc'::text, now());
  elsif new.is_completed = false then
    new.completed_at = null;
  end if;
  return new;
end;
$$ language plpgsql set search_path = '';

create trigger on_todos_completion
  before insert or update of is_completed on public.todos
  for each row execute procedure public.handle_todo_completion();

-- Trigger Function: Server-side Sequential Positioning
create or replace function public.handle_todo_auto_position()
returns trigger as $$
begin
  if new.position = 0 then
    select coalesce(max(position) + 1, 0) into new.position
    from public.todos
    where user_id = new.user_id;
  end if;
  return new;
end;
$$ language plpgsql set search_path = '';

create trigger on_todos_auto_position
  before insert on public.todos
  for each row execute procedure public.handle_todo_auto_position();

-- Supabase Realtime Broadcasting
alter table public.todos replica identity full;
alter table public.categories replica identity full;
alter publication supabase_realtime add table public.todos;
alter publication supabase_realtime add table public.categories;
