-- Book Journal: the tables, in Supabase (Postgres).
--
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It is safe to run again: tables are only created if missing; functions and policies are replaced.
-- The only thing it removes is the old favorite mark on books, which is no longer used.
-- Every name starts with book_, so it can also share a project with other apps.
--
-- Every table has a user_id, and Row Level Security (RLS) lets each signed-in person see and
-- change only their own rows. Visitors who are not signed in get nothing.

-- ---------- tables ----------

-- A series, such as Harry Potter. Progress is counted from the books, not stored.
create table if not exists public.book_series (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  notion_id  text,                       -- set on imported rows, so a second import skips them
  name       text not null check (btrim(name) <> ''),
  total      int check (total > 0),      -- how many books the series has
  language   text,
  authors    text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id, notion_id)
);

-- One row per edition on your shelf. A translation you also read is its own row.
create table if not exists public.book_books (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users on delete cascade,
  notion_id         text,
  title             text not null check (btrim(title) <> ''),
  authors           text[] not null default '{}',
  status            text not null default 'tbr' check (status in ('tbr', 'reading', 'finished', 'stopped')),
  language          text,
  format            text check (format in ('Audiobook', 'Digital', 'Physical')),
  rating            numeric(4,2) check (rating between 0 and 10),
  genres            text[] not null default '{}',
  main_characters   text[] not null default '{}',
  pages             int check (pages > 0),
  release_year      int,
  series_id         uuid references public.book_series on delete set null,
  series_no         numeric(5,1),        -- 2, or 2.5 for a story between two books
  work_id           uuid,                -- books with the same work_id are one story in different languages
  original_language text,
  original_title    text,
  read_before       boolean not null default false, -- already read once before the first date in this journal
  description       text,
  notes             text not null default '',
  photos            text[] not null default '{}',
  cover_url         text,
  cover_options     text[] not null default '{}',   -- other covers the lookup found
  lookup_status     text not null default 'none' check (lookup_status in ('none', 'pending', 'done', 'not_found', 'failed')),
  lookup_error      text,
  lookup_at         timestamptz,         -- when the last lookup started
  created_at        timestamptz not null default now(),
  unique (user_id, notion_id)
);
create index if not exists book_books_series on public.book_books (series_id);
alter table public.book_books drop column if exists favorite; -- favorites are the books rated 9 or more
alter table public.book_books add column if not exists with_alex boolean not null default false; -- read together with Alex

-- One row each time you read a book, so a second read keeps the first one's dates.
create table if not exists public.book_reads (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  book_id     uuid not null references public.book_books on delete cascade,
  started_on  date,                      -- null when only the finish date is known
  finished_on date,                      -- null while you are still reading
  check (started_on is not null or finished_on is not null),
  check (finished_on >= started_on)
);
create index if not exists book_reads_book on public.book_reads (book_id);
-- A book can only be in the middle of one read at a time.
create unique index if not exists book_reads_one_open on public.book_reads (book_id) where finished_on is null;

create table if not exists public.book_quotes (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  notion_id      text,
  book_id        uuid references public.book_books on delete set null,
  quote          text not null check (btrim(quote) <> ''),
  character_name text,
  chapter        text,
  page           text,                   -- a page number, or a Kindle location
  created_at     timestamptz not null default now(),
  unique (user_id, notion_id)
);
create index if not exists book_quotes_book on public.book_quotes (book_id);

-- Favorite characters.
create table if not exists public.book_characters (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  notion_id  text,
  book_id    uuid references public.book_books on delete set null,
  name       text not null check (btrim(name) <> ''),
  image_url  text,
  notes      text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, notion_id)
);
create index if not exists book_characters_book on public.book_characters (book_id);

-- How many books you want to finish in a year.
create table if not exists public.book_goals (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  year    int not null,
  target  int not null check (target > 0),
  primary key (user_id, year)
);

-- Keys for iPhone Shortcuts. Only a hash is kept, so a key can't be read back from here.
create table if not exists public.book_api_keys (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  name         text not null,
  key_hash     text not null unique,     -- SHA-256, as hex
  timezone     text not null,            -- decides which day "today" is, e.g. America/Los_Angeles
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);

-- ---------- security: everyone sees only their own rows ----------

do $$
declare t text;
begin
  foreach t in array array['book_series', 'book_books', 'book_reads', 'book_quotes', 'book_characters', 'book_goals', 'book_api_keys'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    -- (select auth.uid()) instead of auth.uid(): Postgres runs it once per query, not once per row
    execute format('create policy "own rows" on public.%I for all to authenticated
                      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
  end loop;
end $$;

-- ---------- actions that change several rows together ----------

-- Moves a book to another shelf and keeps its reading dates in step.
--   reading   opens a new read on p_day, unless one is already open
--   finished  closes the open read on p_day, or records a read with only a finish date
--   tbr       removes the open read: the book was not really started
--   stopped   keeps the open read, so the start date is still there if you pick the book up again
create or replace function public.book_set_status(p_book uuid, p_status text, p_day date)
returns void
language plpgsql
security invoker -- runs as the caller, so the policies above still apply
set search_path = ''
as $$
declare
  v_user uuid;
  v_status text;
begin
  select user_id, status into v_user, v_status from public.book_books where id = p_book for update;
  if v_user is null then
    raise exception 'This book is not in your library.';
  end if;
  if v_status = p_status then
    return;
  end if;

  if p_status = 'reading' then
    insert into public.book_reads (user_id, book_id, started_on) values (v_user, p_book, p_day)
      on conflict (book_id) where finished_on is null do nothing;
  elsif p_status = 'finished' then
    update public.book_reads set finished_on = p_day where book_id = p_book and finished_on is null;
    if not found then
      insert into public.book_reads (user_id, book_id, finished_on) values (v_user, p_book, p_day);
    end if;
  elsif p_status = 'tbr' then
    delete from public.book_reads where book_id = p_book and finished_on is null;
  end if;

  update public.book_books set status = p_status where id = p_book;
end $$;

-- Adds a book, or moves it when it is already in the library. So "I'm reading X" works whether or not
-- X was on the to-read list. A finished book is never moved back to the to-read list.
-- Returns { id, title, result } where result is 'added', 'moved' or 'unchanged'.
create or replace function public.book_add(
  p_user uuid, p_title text, p_authors text[], p_status text, p_day date,
  p_language text default null, p_format text default null, p_rating numeric default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_title text := btrim(p_title);
  v_book public.book_books;
  v_result text := 'unchanged';
begin
  -- Two taps on the same Shortcut wait for each other, so they can't both add the book.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || lower(normalize(v_title)), 0));

  select * into v_book from public.book_books b
    where b.user_id = p_user
      and lower(normalize(btrim(b.title))) = lower(normalize(v_title))
      and (cardinality(p_authors) = 0 or cardinality(b.authors) = 0
           or exists (select 1 from unnest(b.authors) x, unnest(p_authors) y
                      where lower(normalize(x)) = lower(normalize(y))))
      and (p_language is null or b.language is null or b.language = p_language)
    order by case b.status when 'reading' then 0 when 'tbr' then 1 when 'stopped' then 2 else 3 end, b.created_at
    limit 1;

  if v_book.id is null then
    insert into public.book_books (user_id, title, authors, language, format)
      values (p_user, v_title, p_authors, p_language, p_format)
      returning * into v_book;
    v_result := 'added';
  end if;

  if v_book.status <> p_status and not (p_status = 'tbr' and v_result <> 'added') then
    perform public.book_set_status(v_book.id, p_status, p_day);
    if v_result <> 'added' then
      v_result := 'moved';
    end if;
  end if;

  update public.book_books set
    rating = coalesce(p_rating, rating),
    format = coalesce(p_format, format),
    authors = case when cardinality(authors) = 0 then p_authors else authors end,
    language = coalesce(language, p_language)
    where id = v_book.id;

  return jsonb_build_object('id', v_book.id, 'title', v_book.title, 'result', v_result);
end $$;

-- Saves the dates of one read (p_read is null for a new one) and keeps the book's shelf in step:
-- a read without a finish date means you are reading it; finishing the last open one finishes the book.
create or replace function public.book_save_read(p_read uuid, p_book uuid, p_started date, p_finished date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid;
begin
  select user_id into v_user from public.book_books where id = p_book for update;
  if v_user is null then
    raise exception 'This book is not in your library.';
  end if;
  if p_read is null then
    insert into public.book_reads (user_id, book_id, started_on, finished_on) values (v_user, p_book, p_started, p_finished);
  else
    update public.book_reads set started_on = p_started, finished_on = p_finished where id = p_read and book_id = p_book;
  end if;
  if exists (select 1 from public.book_reads where book_id = p_book and finished_on is null) then
    update public.book_books set status = 'reading' where id = p_book and status <> 'stopped';
  else
    update public.book_books set status = 'finished' where id = p_book and status <> 'finished';
  end if;
end $$;

-- Marks the books in p_with as read with Alex and takes the mark off the ones in p_without.
create or replace function public.book_set_alex(p_with uuid[], p_without uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.book_books set with_alex = (id = any(p_with)) where id = any(p_with || p_without);
$$;

-- Saves a whole import, or nothing at all when any row is wrong.
create or replace function public.book_import(p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.book_series (id, notion_id, name, total, language, authors)
    select id, notion_id, name, total, language, authors
    from jsonb_populate_recordset(null::public.book_series, p_data -> 'series');

  insert into public.book_books (id, notion_id, title, authors, status, language, format, rating, genres,
      main_characters, pages, release_year, series_id, work_id, original_language, read_before, notes, photos)
    select id, notion_id, title, authors, status, language, format, rating, genres,
      main_characters, pages, release_year, series_id, work_id, original_language, read_before, notes, photos
    from jsonb_populate_recordset(null::public.book_books, p_data -> 'books');

  insert into public.book_reads (book_id, started_on, finished_on)
    select book_id, started_on, finished_on
    from jsonb_populate_recordset(null::public.book_reads, p_data -> 'reads');

  insert into public.book_quotes (notion_id, book_id, quote, character_name, chapter, page)
    select notion_id, book_id, quote, character_name, chapter, page
    from jsonb_populate_recordset(null::public.book_quotes, p_data -> 'quotes');

  insert into public.book_characters (notion_id, book_id, name)
    select notion_id, book_id, name
    from jsonb_populate_recordset(null::public.book_characters, p_data -> 'characters');
end $$;

revoke execute on function public.book_set_status(uuid, text, date) from public, anon;
revoke execute on function public.book_add(uuid, text, text[], text, date, text, text, numeric) from public, anon;
revoke execute on function public.book_save_read(uuid, uuid, date, date) from public, anon;
revoke execute on function public.book_set_alex(uuid[], uuid[]) from public, anon;
revoke execute on function public.book_import(jsonb) from public, anon;
grant execute on function public.book_set_status(uuid, text, date) to authenticated, service_role;
grant execute on function public.book_add(uuid, text, text[], text, date, text, text, numeric) to authenticated, service_role;
grant execute on function public.book_save_read(uuid, uuid, date, date) to authenticated;
grant execute on function public.book_set_alex(uuid[], uuid[]) to authenticated;
grant execute on function public.book_import(jsonb) to authenticated;

-- ---------- pictures ----------

-- Covers and photos. Anyone who has a picture's exact link can open it; only you can add or remove yours.
-- Each person's files are in a folder named after their user id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('book-images', 'book-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
  on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "book images: own folder" on storage.objects;
create policy "book images: own folder" on storage.objects for all to authenticated
  using (bucket_id = 'book-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'book-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
