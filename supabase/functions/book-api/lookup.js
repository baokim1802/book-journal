// Finds a book's details and cover: searches the web for the details and for pages that show the book,
// then compares the pictures from those pages and from Open Library and picks the real cover.
import { IMAGE_BUCKET, LANGUAGE, LOOKUP, MAX_IMAGE_BYTES, lookupPatch } from '../_shared/rules.js';

const MODEL = 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'; // a refused request is answered by another model
const MAX_TOKENS = 16000;
const MAX_SEARCHES = 5;
const MAX_RESUMES = 3;
const MAX_CANDIDATES = 6;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const USER_AGENT = 'Mozilla/5.0 (compatible; BookJournal/1.0)';
const STOP = { PAUSED: 'pause_turn', TOOL: 'tool_use', REFUSED: 'refusal' };

const SAVE_TOOL = 'save_book';
const COVER_TOOL = 'choose_cover';

const text = (description) => ({ type: 'string', description });
const list = (description) => ({ type: 'array', items: { type: 'string' }, description });
const number = (type, description) => ({ type: [type, 'null'], description });
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const saveTool = {
  name: SAVE_TOOL,
  description: 'Save what you found about the book. Call it exactly once, at the end.',
  strict: true,
  input_schema: object({
    found: { type: 'boolean', description: 'false when you could not tell which book this is' },
    authors: list('Author names, written the way this edition writes them. No translators.'),
    language: text(`Language of the title as given: "${LANGUAGE.ENGLISH}", "${LANGUAGE.VIETNAMESE}", or another language's own name`),
    genres: list('1 to 4 genres. Reuse the genres already in the journal when they fit.'),
    mainCharacters: list('1 to 4 main characters, with their names as in this edition. Empty for non-fiction without characters.'),
    pages: number('integer', 'Pages in this edition, or null'),
    releaseYear: number('integer', 'Year the original work first came out, or null'),
    originalLanguage: text('English name of the language the work was first written in, e.g. "Chinese". Empty if unknown.'),
    originalTitle: text('Title in the original language. Empty if unknown or the same as the given title.'),
    seriesName: text('Series name, spelled like the one already in the journal when it is there. Empty if none.'),
    seriesNumber: number('number', 'Place in the series, or null'),
    description: text('One or two sentences on what the book is about, without spoilers, in the language of the given title'),
    pageUrls: list('Up to 4 https pages about this exact edition that show its cover: shops, publishers, Goodreads, reading sites'),
  }),
};

const coverTool = {
  name: COVER_TOOL,
  description: 'Save which picture is the cover.',
  strict: true,
  input_schema: object({ number: number('integer', 'Number of the best cover picture, or null when none is a cover of this book') }),
};

/** Sends one question, resuming long web searches, and returns what was passed to `tool` (null if it was never called). */
async function askForTool(claude, { tool, tools, content, effort, signal }) {
  const messages = [{ role: 'user', content }];
  let container;
  for (let i = 0; i <= MAX_RESUMES; i++) {
    const reply = await claude.beta.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort },
      tools,
      messages,
      ...(container ? { container } : {}),
    }, { signal });
    if (reply.stop_reason === STOP.REFUSED) throw new Error('The lookup service declined this book.');
    const call = reply.content.find((b) => b.type === 'tool_use' && b.name === tool);
    if (call && reply.stop_reason === STOP.TOOL) return call.input;
    if (reply.stop_reason !== STOP.PAUSED) return null;
    container = reply.container?.id ?? container;
    messages.push({ role: 'assistant', content: reply.content });
  }
  throw new Error('The search took too long. Please try again.');
}

function findDetails(claude, book, journal, signal) {
  const given = { title: book.title, authors: book.authors, language: book.language, series: book.seriesName };
  return askForTool(claude, {
    tool: SAVE_TOOL,
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: MAX_SEARCHES }, saveTool],
    effort: 'low',
    signal,
    content: `Find the details of this book for my reading journal. Search the web, then call ${SAVE_TOOL}.
Many of my books are Vietnamese editions, including Chinese web novels known by their Vietnamese title. Search in the language of the title.
Leave a field empty or null when you did not find it. Do not guess.

Book: ${JSON.stringify(given)}
Genres already in the journal: ${JSON.stringify(journal.genres)}
Series already in the journal: ${JSON.stringify(journal.series.map((s) => s.name))}`,
  });
}

// ---------- pictures ----------

/** Only normal https websites: no addresses on a private network. */
export function isPublicUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  const host = url.hostname;
  return url.protocol === 'https:' && host.includes('.') && !/^[\d.]+$/.test(host) && !host.startsWith('[')
    && !/\.(local|internal|localhost)$/.test(host);
}

async function download(fetchUrl, url, maxBytes, signal) {
  if (!isPublicUrl(url)) return null;
  try {
    const res = await fetchUrl(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
    });
    if (!res.ok || Number(res.headers.get('content-length')) > maxBytes) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > maxBytes) return null;
    return { bytes, type: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
  } catch {
    return null; // a page that can't be opened is skipped; the others may still have the cover
  }
}

/** The picture a page shows when it is shared. On a book page this is nearly always the cover. */
export function sharedImage(html, pageUrl) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/(property|name)\s*=\s*["']?(og:image|twitter:image)["'\s>]/i.test(tag)) continue;
    const content = tag.match(/content\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!content) continue;
    try { return new URL((content[1] ?? content[2]).replaceAll('&amp;', '&'), pageUrl).href; } catch { /* not a usable address */ }
  }
  return null;
}

async function pageCover(fetchUrl, pageUrl, signal) {
  const page = await download(fetchUrl, pageUrl, MAX_PAGE_BYTES, signal);
  return page && sharedImage(new TextDecoder().decode(page.bytes), pageUrl);
}

async function openLibraryCovers(fetchUrl, title, author, signal) {
  const q = new URLSearchParams({ title, limit: '3', fields: 'cover_i', ...(author ? { author } : {}) });
  const res = await download(fetchUrl, `https://openlibrary.org/search.json?${q}`, MAX_PAGE_BYTES, signal);
  if (!res) return [];
  try {
    const { docs } = JSON.parse(new TextDecoder().decode(res.bytes));
    return docs.filter((d) => d.cover_i).map((d) => `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`);
  } catch {
    return [];
  }
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Pictures that could be the cover, each with its address. */
async function coverCandidates(fetchUrl, book, found, signal) {
  const author = (book.authors[0] || found.authors[0]) ?? '';
  const [pages, library] = await Promise.all([
    Promise.all(found.pageUrls.map((url) => pageCover(fetchUrl, url, signal))),
    openLibraryCovers(fetchUrl, book.title, author, signal),
  ]);
  const urls = [...new Set([...pages, ...library].filter(Boolean))].slice(0, MAX_CANDIDATES);
  const images = await Promise.all(urls.map(async (url) => {
    const image = await download(fetchUrl, url, MAX_IMAGE_BYTES, signal);
    return image && IMAGE_EXT[image.type] ? { url, ...image } : null;
  }));
  return images.filter(Boolean);
}

async function chooseCover(claude, book, found, candidates, signal) {
  const answer = await askForTool(claude, {
    tool: COVER_TOOL,
    tools: [coverTool],
    effort: 'low',
    signal,
    content: [
      ...candidates.flatMap((c, i) => [
        { type: 'text', text: `Picture ${i + 1}:` },
        { type: 'image', source: { type: 'base64', media_type: c.type, data: toBase64(c.bytes) } },
      ]),
      {
        type: 'text',
        text: `Which picture is the front cover of "${book.title}" by ${(book.authors.length ? book.authors : found.authors).join(', ') || 'an unknown author'}?
Prefer the edition in the language of that title, and a clean front cover over a photo or a banner.
A cover of another edition of the same book is fine when there is nothing better. Logos and other books are not. Call ${COVER_TOOL}.`,
      },
    ],
  });
  return candidates[(answer?.number ?? 0) - 1] ?? null;
}

const storeCover = (db, book, image) =>
  db.upload(IMAGE_BUCKET, `${book.user_id}/${crypto.randomUUID()}.${IMAGE_EXT[image.type]}`, image.bytes, image.type);

/** Copies a picture from a website and makes it the book's cover. Returns false when it can't be used. */
export async function saveCoverFrom({ db, fetchUrl, book, url, signal }) {
  const image = await download(fetchUrl, url, MAX_IMAGE_BYTES, signal);
  if (!image || !IMAGE_EXT[image.type]) return false;
  await db.update('book_books', `id=eq.${book.id}`, { cover_url: await storeCover(db, book, image) });
  return true;
}

// ---------- the whole lookup ----------

/**
 * Looks up one book and saves what it found. Returns the book's new lookup status.
 * `db` is the small database client from db.js, `claude` an Anthropic client, `fetchUrl` the fetch to use for websites.
 */
export async function lookUpBook({ db, claude, fetchUrl, book, signal }) {
  const mine = `user_id=eq.${book.user_id}`;
  const save = (patch) => db.update('book_books', `id=eq.${book.id}`, patch);
  await save({ lookup_status: LOOKUP.PENDING, lookup_error: null, lookup_at: new Date().toISOString() });
  try {
    const [series, others] = await Promise.all([
      db.select('book_series', `select=id,name&${mine}`),
      db.select('book_books', `select=genres&${mine}`),
    ]);
    const journal = { series, genres: [...new Set(others.flatMap((b) => b.genres))] };
    const seriesName = series.find((s) => s.id === book.series_id)?.name ?? null;
    const found = await findDetails(claude, { ...book, seriesName }, journal, signal);
    if (!found?.found) {
      await save({ lookup_status: LOOKUP.NOT_FOUND });
      return LOOKUP.NOT_FOUND;
    }

    const candidates = await coverCandidates(fetchUrl, book, found, signal);
    const patch = { cover_options: candidates.map((c) => c.url) };
    if (!book.cover_url && candidates.length) {
      const cover = await chooseCover(claude, book, found, candidates, signal);
      if (cover) patch.cover_url = await storeCover(db, book, cover);
    }

    // Read the book again: you may have typed something in while the search was running.
    const [now] = await db.select('book_books', `select=*&id=eq.${book.id}`);
    if (!now) return LOOKUP.DONE; // deleted in the meantime
    if (now.cover_url) delete patch.cover_url;
    await save({ ...lookupPatch(now, found, series), ...patch, lookup_status: LOOKUP.DONE });
    return LOOKUP.DONE;
  } catch (err) {
    await save({ lookup_status: LOOKUP.FAILED, lookup_error: signal.aborted ? 'The search took too long. Please try again.' : err.message });
    return LOOKUP.FAILED;
  }
}
