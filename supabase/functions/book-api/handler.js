// The API. Two kinds of callers:
//   an iPhone Shortcut, with its key in the x-book-key header: adds a book, moves it to another shelf, or lists the books you are reading
//   the website, with the signed-in person's token: looks up a book's details, or saves a cover from a link
import { ADD_RESULT, FORMAT, KEY_HEADER, KEY_PREFIX, MAX_RATING, STATUS, STATUS_LABEL, sameText, sha256Hex, titleCase } from '../_shared/rules.js';
import { lookUpBook, saveCoverFrom } from './lookup.js';

const HTTP = { OK: 200, BAD_REQUEST: 400, UNAUTHORIZED: 401, NOT_FOUND: 404, NOT_ALLOWED: 405, ERROR: 500, NOT_SET_UP: 503 };
const CHECK_VIOLATION = '23514'; // Postgres: a value breaks one of the table's rules
const LOOKUP_DEADLINE_MS = 135_000; // the free plan stops a function after 150 seconds
const MAX_TITLE = 300;
const MAX_LISTED = 3; // books to choose from in the Finish Book shortcut

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': `authorization, apikey, content-type, ${KEY_HEADER}`,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Words a Shortcut may send for each shelf. */
const STATUS_WORDS = {
  [STATUS.READING]: ['reading', 'now reading'],
  [STATUS.TBR]: ['tbr', 'to read', 'to be read', 'want to read'],
  [STATUS.FINISHED]: ['finished', 'done', 'read'],
  [STATUS.STOPPED]: ['stopped'],
};

/** Which book to finish when several have the same title. */
const FINISH_FIRST = [STATUS.READING, STATUS.TBR, STATUS.STOPPED, STATUS.FINISHED];

class BadRequest extends Error {}

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const textOf = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).normalize('NFC').trim() : '');

function statusOf(word) {
  if (!word) return STATUS.TBR;
  const match = Object.entries(STATUS_WORDS).find(([, words]) => words.includes(word.toLowerCase()));
  if (!match) throw new BadRequest(`I don't know the status "${word}". Use "reading", "to read" or "finished".`);
  return match[0];
}

function formatOf(word) {
  if (!word) return null;
  const match = Object.values(FORMAT).find((f) => sameText(f, word));
  if (!match) throw new BadRequest(`I don't know the format "${word}". Use ${Object.values(FORMAT).join(', ')}.`);
  return match;
}

function ratingOf(value) {
  if (!value) return null;
  const rating = Number(value.replace(',', '.'));
  if (!(rating >= 0 && rating <= MAX_RATING)) throw new BadRequest(`The rating must be a number from 0 to ${MAX_RATING}.`);
  return rating;
}

function dayOf(value, timezone) {
  if (!value) return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date()); // en-CA writes 2026-12-18
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new BadRequest('The date must look like 2026-12-18.');
  }
  return value;
}

const MESSAGE = {
  [ADD_RESULT.ADDED]: (title, shelf) => `📖 Added "${title}" to ${shelf}`,
  [ADD_RESULT.MOVED]: (title, shelf) => `📖 Moved "${title}" to ${shelf}`,
  [ADD_RESULT.UNCHANGED]: (title) => `👌 "${title}" is already in your journal`,
};

export function createHandler({ db, claude, fetchUrl, runInBackground }) {
  function startLookup(book) {
    const work = lookUpBook({ db, claude, fetchUrl, book, signal: AbortSignal.timeout(LOOKUP_DEADLINE_MS) });
    runInBackground(work); // keeps going when the phone or the browser hangs up
    return work;
  }

  /** Titles of the books you are reading, the one you started last first. */
  async function listReading(user) {
    const books = await db.select('book_books', `select=title,book_reads(started_on)&user_id=eq.${user}&status=eq.${STATUS.READING}&book_reads.finished_on=is.null&order=created_at.desc`);
    const startOf = (book) => book.book_reads[0]?.started_on ?? '';
    const titles = books.sort((a, b) => startOf(b).localeCompare(startOf(a))).slice(0, MAX_LISTED).map((b) => b.title);
    return reply(HTTP.OK, { books: titles, message: titles.length ? 'Which book did you finish?' : 'You are not reading any book right now.' });
  }

  /** The book in the journal with this title, or undefined. When there are several, the one you are reading comes first. */
  async function findBook({ p_user, p_title, p_authors, p_language }) {
    const books = await db.select('book_books', `select=title,authors,language,status&user_id=eq.${p_user}&order=created_at`);
    const matches = books.filter((b) => sameText(b.title, p_title)
      && (!p_authors.length || !b.authors.length || b.authors.some((x) => p_authors.some((y) => sameText(x, y))))
      && (!p_language || !b.language || b.language === p_language));
    return FINISH_FIRST.map((status) => matches.find((b) => b.status === status)).find(Boolean);
  }

  async function addFromShortcut(key, body) {
    const hash = await sha256Hex(key);
    const [owner] = await db.select('book_api_keys', `select=id,user_id,timezone&key_hash=eq.${hash}`);
    if (!owner) return reply(HTTP.UNAUTHORIZED, { message: 'This key does not work any more. Make a new one in Book Journal → Settings.' });

    const list = textOf(body.list);
    if (list) {
      if (statusOf(list) !== STATUS.READING) throw new BadRequest('Only the list "reading" is available.');
      return await listReading(owner.user_id);
    }

    const title = textOf(body.title);
    if (!title) throw new BadRequest('Send a title.');
    if (title.length > MAX_TITLE) throw new BadRequest('That title is too long.');
    const status = statusOf(textOf(body.status));
    const args = {
      p_user: owner.user_id,
      p_title: titleCase(title),
      p_authors: textOf(body.author).split(',').map((a) => a.trim()).filter(Boolean),
      p_status: status,
      p_day: dayOf(textOf(body.date), owner.timezone),
      p_language: textOf(body.language) || null,
      p_format: formatOf(textOf(body.format)),
      p_rating: ratingOf(textOf(body.rating)),
    };
    if (status === STATUS.FINISHED) {
      // Finishing never adds a book, so a misspelled title can't make a second one.
      const book = await findBook(args);
      if (!book) return reply(HTTP.NOT_FOUND, { message: `"${title}" is not in your journal, so nothing was changed.` });
      Object.assign(args, { p_title: book.title, p_authors: book.authors, p_language: book.language });
    }
    const added = await db.rpc('book_add', args);
    await db.update('book_api_keys', `id=eq.${owner.id}`, { last_used_at: new Date().toISOString() });

    if (added.result === ADD_RESULT.ADDED && claude) {
      const [book] = await db.select('book_books', `select=*&id=eq.${added.id}`);
      startLookup(book);
    }
    return reply(HTTP.OK, { message: MESSAGE[added.result](added.title, STATUS_LABEL[status]), ...added });
  }

  async function answerWebsite(token, body) {
    const user = await db.userOf(token);
    if (!user) return reply(HTTP.UNAUTHORIZED, { message: 'Please sign in again.' });
    const [book] = await db.select('book_books', `select=*&user_id=eq.${user}&id=eq.${encodeURIComponent(textOf(body.bookId))}`);
    if (!book) return reply(HTTP.NOT_FOUND, { message: 'This book is not in your library.' });
    const coverUrl = textOf(body.coverUrl);
    if (coverUrl) {
      const saved = await saveCoverFrom({ db, fetchUrl, book, url: coverUrl, signal: AbortSignal.timeout(LOOKUP_DEADLINE_MS) });
      if (!saved) throw new BadRequest('That link is not a picture I can use. Try another one, or upload the picture.');
      return reply(HTTP.OK, {});
    }
    if (!claude) return reply(HTTP.NOT_SET_UP, { message: 'Automatic lookup is not set up yet: the ANTHROPIC_API_KEY secret is missing in Supabase.' });
    return reply(HTTP.OK, { status: await startLookup(book) });
  }

  return async function handle(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (req.method !== 'POST') return reply(HTTP.NOT_ALLOWED, { message: 'Use POST.' });
    try {
      let body;
      try { body = await req.json(); } catch { body = null; }
      if (!body || typeof body !== 'object') throw new BadRequest('Send the book as JSON.');
      const key = req.headers.get(KEY_HEADER)?.trim();
      if (key?.startsWith(KEY_PREFIX)) return await addFromShortcut(key, body);
      const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
      if (token) return await answerWebsite(token, body);
      return reply(HTTP.UNAUTHORIZED, { message: `Send your key in the ${KEY_HEADER} header.` });
    } catch (err) {
      if (err instanceof BadRequest) return reply(HTTP.BAD_REQUEST, { message: err.message });
      if (err.code === CHECK_VIOLATION) return reply(HTTP.BAD_REQUEST, { message: 'The finish date is before the start date.' });
      console.error(err);
      return reply(HTTP.ERROR, { message: 'Something went wrong in Book Journal. Please try again.' });
    }
  };
}
