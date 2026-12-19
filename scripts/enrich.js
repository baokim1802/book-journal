// The two steps behind /enrich, which fills in book details without the automatic lookup.
//   npm run missing -- 10                 lists up to 10 books without details, as JSON
//   npm run missing -- 10 gaps            lists books that have details but no number of pages, or no number in their series
//   npm run fill -- enrich/found.json     saves what was found; only empty details are filled in
//   npm run missing -- sign-out           forgets the saved sign-in
//
// Signs in with your email and password the first time and keeps the session in .supabase-session.json (git ignores it).
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createClient } from '../app/supa.js';
import { IMAGE_BUCKET, LOOKUP, MAX_IMAGE_BYTES, lookupPatch } from '../supabase/functions/_shared/rules.js';
import { readConfig } from './build.js';

const SESSION_FILE = fileURLToPath(new URL('../.supabase-session.json', import.meta.url));
const COMMAND = { MISSING: 'missing', FILL: 'fill', SIGN_OUT: 'sign-out' };
const GAPS = 'gaps';
const DEFAULT_COUNT = 10;
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

const storage = {
  load() { try { return JSON.parse(readFileSync(SESSION_FILE, 'utf8')); } catch { return null; } },
  save(s) { if (s) writeFileSync(SESSION_FILE, JSON.stringify(s), { mode: 0o600 }); else rmSync(SESSION_FILE, { force: true }); },
};

async function signIn(db) {
  if (db.user) return;
  if (!process.stdin.isTTY) throw new Error('Not signed in. Run "npm run missing" in your own terminal once and sign in there.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let hidden = false;
  rl._writeToOutput = (text) => { if (!hidden) process.stdout.write(text); };
  const ask = (question) => new Promise((resolve) => rl.question(question, resolve));
  const email = await ask('Email: ');
  const password = ask('Password: ');
  hidden = true; // don't show the password while it is typed
  await db.signIn(email.trim(), await password);
  rl.close();
  process.stdout.write('\n');
}

const NO_DETAILS = `lookup_status=in.(${LOOKUP.NONE},${LOOKUP.FAILED})&order=created_at,id`;
// Books tried longest ago come first, so one whose numbers can't be found does not come back right away.
const NO_NUMBERS = `lookup_status=eq.${LOOKUP.DONE}&or=(pages.is.null,and(series_id.not.is.null,series_no.is.null))&order=lookup_at.asc.nullsfirst,id`;

async function missing(db, count, which) {
  const [books, series] = await Promise.all([
    db.select('book_books', `select=*&${which}`),
    db.select('book_series', 'select=id,name&order=id'),
  ]);
  const genres = [...new Set((await db.select('book_books', 'select=genres&order=id')).flatMap((b) => b.genres))];
  console.log(JSON.stringify({
    left: books.length,
    genres,
    series: series.map((s) => s.name),
    books: books.slice(0, count).map((b) => ({
      id: b.id, title: b.title, authors: b.authors, language: b.language, genres: b.genres, mainCharacters: b.main_characters,
      pages: b.pages, releaseYear: b.release_year, series: series.find((s) => s.id === b.series_id)?.name ?? null, seriesNumber: b.series_no, hasCover: !!b.cover_url,
    })),
  }, null, 2));
}

async function uploadCover(db, file) {
  const type = IMAGE_TYPES[extname(file).toLowerCase()];
  const bytes = readFileSync(file);
  if (!type || bytes.length > MAX_IMAGE_BYTES) throw new Error(`${file} must be a JPG, PNG or WebP of at most 5 MB.`);
  return db.upload(IMAGE_BUCKET, `${db.user.id}/${crypto.randomUUID()}${extname(file).toLowerCase()}`, new Blob([bytes], { type }));
}

async function fill(db, file) {
  const series = await db.select('book_series', 'select=id,name&order=id');
  for (const found of JSON.parse(readFileSync(file, 'utf8'))) {
    const [book] = await db.select('book_books', `select=*&id=eq.${found.id}&order=id`);
    if (!book) { console.log(`–  ${found.id} is not in your journal`); continue; }
    if (!found.found) {
      await db.update('book_books', `id=eq.${book.id}`, { lookup_status: LOOKUP.NOT_FOUND });
      console.log(`🤷 ${book.title}: not found`);
      continue;
    }
    const patch = lookupPatch(book, found, series);
    if (found.coverFile && !book.cover_url) patch.cover_url = await uploadCover(db, found.coverFile);
    await db.update('book_books', `id=eq.${book.id}`, { ...patch, lookup_status: LOOKUP.DONE, lookup_error: null, lookup_at: new Date().toISOString() });
    console.log(`✨ ${book.title}: ${Object.keys(patch).join(', ') || 'nothing was missing'}`);
  }
}

try {
  const [command, argument, kind] = process.argv.slice(2);
  const config = readConfig();
  if (!config) throw new Error('Fill in supabase.config.json first.');
  const db = createClient({ ...config, storage });
  if (argument === COMMAND.SIGN_OUT) {
    await db.signOut();
    console.log('Signed out.');
  } else {
    await signIn(db);
    if (command === COMMAND.MISSING) await missing(db, Number(argument) || DEFAULT_COUNT, kind === GAPS ? NO_NUMBERS : NO_DETAILS);
    else if (command === COMMAND.FILL && argument) await fill(db, argument);
    else throw new Error('Use: npm run missing -- 10   or   npm run missing -- 10 gaps   or   npm run fill -- enrich/found.json');
  }
} catch (err) {
  console.error(`🥺 ${err.message}`);
  process.exitCode = 1;
}
