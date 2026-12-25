# 🍄 Book Journal

A reading journal for the web and iPhone. It keeps your books, dates, ratings, quotes, series and favorite characters in your own
[Supabase](https://supabase.com) database, and fills in covers, authors and main characters by itself.

- **Home:** the books you have open (they turn slowly by themselves, or use <<, <, > and >>), a quote of the day, your latest finished books on a shelf, and the year in numbers: how many, in which language, and each month
- **Library:** every book with its cover, author, rating, dates and characters, with search (accents don't matter) and filters by shelf, language, year, format and genre; Top rated there shows every book you rated 9 or more, best first
- **Favorites in Collections:** a list of books you choose yourself. **Choose books** there marks several at once, or tick it in **Edit** on one book. When you open the list, the books come out of an envelope and become cards, with tiny hearts floating behind them. In the library and in a series their cards fill with floating hearts. You can change the title in **Settings**
- **Dates:** moving a book back to Reading on its page removes the finish day and goes on with the same dates. Reading it a second time is **Add dates**, or a Shortcut, which keeps the first time
- **Collections:** series with progress, favorite characters, the same story in several languages, repeat reads, your own favorites, and authors
- **Quotes:** one at a time, turning by itself (the arrows go around, from the last to the first and back), or several together with **All quotes**, each with a link to its book. Quotes from the book you finished last come first. The house button under a quote puts it on Home for today; press it again to take it off. The pencil next to it opens the quote to change it. Tomorrow Home chooses by itself again
- **Stats and calendar:** ratings, genres, authors, a yearly goal, and which days you were reading
- **Settings:** the name of your journal, the title of your favorites list, pink or evening colors, a background for Home and Quotes (window light, roses, pressed flowers, water drop, watercolor, silk, open book, your own pictures, or a surprise each day), import, backup and Shortcut keys
- **Backgrounds dress the whole app:** roses put classic roses and buds everywhere, mostly painted, some in ink, embroidery, cut paper or wax, with small open roses in between, with a little fox and its rose next to your book. On a computer each page except Home has a picture in the corner, another one each time you open a page and with every quote: the little prince on his planet, a rose under glass, a fox on the moon, a vase, a basket and more. On a phone these pictures are on Quotes. In Stats a month without books shows a closed bud. The others have small charms and a friend next to your book: a sleeping cat in the window light, a duck on the water, a painted snail, a rabbit with a silk bow, a bee at the pressed flowers, and a bookworm in the open book
- **My pictures:** a background made of your own pictures (Settings → My pictures). A plain background is cut away, and a sheet of stickers becomes single pictures. You choose which ones to keep and where each one goes: by your book, on covers and titles, or behind the book. Moving pictures are used as they are, without cutting. Up to 16 pictures. They take turns: the one by your book changes with every page, book and quote and when you refresh, the others with every page. They are stored in your account like covers: only someone with the exact link can open one
- **iPhone Shortcuts:** add a book, or move it to Reading or Finished, without opening the app
- **Import from Notion**, a backup file, and an offline copy to look things up without internet

## Set it up

You need Node 26 or newer (`nvm use`). There is nothing to install.

### 1. Database

1. In Supabase, create a project with a general name such as `personal-apps`: it can hold all your personal apps (book journal, budget, …). Every table, function and picture folder of this app starts with `book`, so apps don't mix. One account signs in to all of them, and they share the free plan's limits. A project you already have works too.
2. **SQL Editor → New query**: paste all of [`supabase/schema.sql`](supabase/schema.sql) and run it.
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". This matters: anyone who can sign up could use your lookups.
4. **Authentication → URL Configuration → Redirect URLs**: add your website (`https://<you>.github.io/<repo>/`) and `http://localhost:4341/`. Each app adds its own address here. The **Site URL** can only be one address: use the app you open most.
5. **Authentication → Users → Add user**: create your own account.
6. Put the **Project URL** and the **publishable key** (Project Settings → API Keys) into `supabase.config.json`. Both are safe to publish: without a sign-in they open nothing. Never put a secret key there.

Try it with `npm start`, then open http://localhost:4341.

### 2. Function (Shortcuts and automatic lookup)

```bash
npx supabase login
npx supabase functions deploy book-api --use-api --remote=<project id>
```

The project id is the first part of the Project URL. Shortcuts work after this step.

For the automatic lookup, create an API key at [platform.claude.com](https://platform.claude.com) and save it in Supabase under
**Edge Functions → Secrets** as `ANTHROPIC_API_KEY`. Claude Max plans include monthly API credits: link them on claude.ai under
**Settings → Billing**. When the credits run out, lookups stop until the next month; nothing else in the app changes.

Without a key, use `/enrich` in Claude Code (below) instead.

### 3. Website

Push to GitHub, then in the repository set **Settings → Pages → Source** to **GitHub Actions**. Every push to `main` publishes the site.
Your books are not in the repository; they stay in Supabase.

On the iPhone, open the site in Safari → **Share → Add to Home Screen**.

### 4. Your Notion journal

In Notion: **••• → Export → Markdown & CSV**, with subpages. In the app: **Settings → Import from Notion**. You see what will be
added before anything is saved. Importing again only adds new entries and never changes the ones you have.

Photos in HEIC format can only be opened by Safari. In another browser the import skips them and tells you which.

## iPhone Shortcut

**Settings → New key** shows your key, the address and the steps. The request:

```bash
curl -X POST https://<project id>.supabase.co/functions/v1/book-api \
  -H 'x-book-key: bk_…' -H 'Content-Type: application/json' \
  -d '{"title": "The Nightingale", "status": "reading"}'
```

| Field | |
|---|---|
| `title` | required |
| `status` | `to read` (used when empty), `reading`, `finished` or `stopped` |
| `author` | several names with commas between them |
| `date` | the day you started or finished, like `2026-12-18`; today when empty |
| `rating` | 0 to 10 |
| `language`, `format` | format is `Audiobook`, `Digital` or `Physical` |

A book that is already in the journal is moved to the new shelf, not added twice. A new title gets its capitals by itself, here and on the website: "animal farm" becomes "Animal Farm". To write it another way, edit the book.
`finished` only works for a book that is already in the journal: it never adds one. The answer has a `message` to show as a notification.

To choose from a list in a Shortcut, send `{"list": "reading"}` first. The answer has `books`: the titles of the three books you started last, out of
the ones you are reading. Send the chosen title with the status `finished`.

A key can only add, move and list books. Delete it in Settings to turn it off.

## Filling in details

- **Automatic:** every new book is looked up when you add it. **Settings → Fill in all** does every book that is missing details, two at a time, while the page is open. You can stop and go on later. Books that end up without a cover can be searched again from the same place.
- **From Claude Code:** open it in this folder and run `/enrich 10`. It looks up ten books and needs no API key. `/enrich 10 gaps` finds only the missing page counts and series numbers of books that were looked up before. The first time, run `npm run missing` in a terminal to sign in.

Both only fill in empty details. To use another cover, open the book → **Change cover**.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Build the site and open it at http://localhost:4341 |
| `npm run dev` | The whole app with a local test database in Docker. Nothing reaches your real journal |
| `npm test` | Tests of the database, the API and the import (needs Docker) |
| `npm run build` | Build the site into `dist/` |
| `npm run missing -- 10` (or `-- 10 gaps`) / `npm run fill -- <file>` | The two steps behind `/enrich` |

## Layout

```
app/                      the website: app.js (actions), pages.js (screens), data.js (your journal), …
supabase/schema.sql       tables, privacy rules and the functions that change several rows together
supabase/functions/       book-api (Shortcuts and lookup); _shared/rules.js is also used by the website
scripts/                  build, and the /enrich steps
tests/                    tests, and a local stand-in for Supabase
```

Good to know: Supabase pauses a free project after a week without activity; press **Restore** in its dashboard and nothing is lost.
Moving pictures (GIF, animated WebP) keep moving and can be up to 5 MB.

Covers and photos can be opened by anyone who has their exact, unguessable link.
