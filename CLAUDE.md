# Book Journal

Reading journal: a static website (GitHub Pages, installable on iPhone) on Supabase. Plain JavaScript modules, no dependencies, Node 26+. See `README.md`.

- `app/rules.js` is a link to `supabase/functions/_shared/rules.js`: names and rules used by the website, the function and the scripts. New constants go there.
- `supabase/schema.sql` must stay safe to run again on a database with data (`create table if not exists`; add `alter table … add column if not exists` for new columns).
- Changes that touch several rows (shelf + dates, adding, importing) are Postgres functions, so they happen together or not at all.
- The function uses the project's secret key, which skips Row Level Security: every query there must be limited to the caller's `user_id`.
- A lookup only fills empty details (`lookupPatch`). It never replaces what the user typed.
- The Supabase project is shared with other personal apps (budget, …). Everything this app creates there starts with `book_` or `book-`; a new app uses its own prefix, its own `schema.sql` and its own repository.
- `notion_export/` and `enrich/` hold personal data and are not in git.
- Test with `npm test`; try changes in the browser with `npm run dev` (local database, sample lookups).
