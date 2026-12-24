// Your journal in memory, and every change to it. A copy stays on this device so the app opens offline.
import { API_FUNCTION, IMAGE_BUCKET, MAX_IMAGE_BYTES, LOOKUP, STATUS, titleCase } from './rules.js';
import { byFinishDate, pickOfTheDay, today } from './stats.js';

const COPY = 'book:data';
const SESSION = 'book:session';
const STALE_LOOKUP_MS = 3 * 60 * 1000; // a lookup never runs this long, so it was cut off

export const TABLE = { BOOKS: 'book_books', READS: 'book_reads', SERIES: 'book_series', QUOTES: 'book_quotes', CHARACTERS: 'book_characters', GOALS: 'book_goals', KEYS: 'book_api_keys' };
const NO_DATA = { books: [], reads: [], series: [], quotes: [], characters: [], goals: [] };

export const sessionStorage = {
  load() { try { return JSON.parse(localStorage.getItem(SESSION)); } catch { return null; } },
  save(s) { if (s) localStorage.setItem(SESSION, JSON.stringify(s)); else localStorage.removeItem(SESSION); },
};

let db;
let raw = NO_DATA;
export const state = { books: [], series: [], quotes: [], characters: [], goals: [], offline: false };

export function connect(client) {
  db = client;
  try { raw = { ...NO_DATA, ...JSON.parse(localStorage.getItem(COPY)) }; } catch { raw = NO_DATA; }
  link();
}

/** Connects the rows: every book gets its reads, its series and its quotes. */
function link() {
  const series = new Map(raw.series.map((s) => [s.id, { ...s, books: [] }]));
  const books = new Map(raw.books.map((b) => [b.id, { ...b, reads: [], quotes: [], series: series.get(b.series_id) ?? null }]));
  for (const b of books.values()) b.series?.books.push(b);
  for (const r of raw.reads) books.get(r.book_id)?.reads.push(r);
  for (const b of books.values()) b.reads.sort((x, y) => (y.finished_on ?? '9999').localeCompare(x.finished_on ?? '9999')); // an open read first, then the newest
  const withBook = (row) => ({ ...row, book: books.get(row.book_id) ?? null });
  state.books = [...books.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.title.localeCompare(b.title));
  state.series = [...series.values()].sort((a, b) => a.name.localeCompare(b.name));
  state.quotes = raw.quotes.map(withBook).sort(byFinishDate);
  state.characters = raw.characters.map(withBook);
  for (const q of state.quotes) q.book?.quotes.push(q);
  state.goals = raw.goals;
}

const keepCopy = () => { try { localStorage.setItem(COPY, JSON.stringify(raw)); } catch { /* storage is full: the app still works online */ } };

/** Loads everything from the account. Offline, the copy on this device stays in use. */
export async function refresh() {
  try {
    const all = (table, order = 'id') => db.select(table, `select=*&order=${order}`);
    const [books, reads, series, quotes, characters, goals] = await Promise.all([
      all(TABLE.BOOKS), all(TABLE.READS), all(TABLE.SERIES), all(TABLE.QUOTES, 'created_at,id'), all(TABLE.CHARACTERS, 'created_at,id'), all(TABLE.GOALS, 'year'),
    ]);
    raw = { books, reads, series, quotes, characters, goals };
    state.offline = false;
    keepCopy();
    link();
  } catch (err) {
    if (err.status) throw err;
    state.offline = true;
  }
}

export const bookById = (id) => state.books.find((b) => b.id === id);
const searching = new Set(); // books this page is looking up right now
export const isLookingUp = (book) => searching.has(book.id)
  || (book.lookup_status === LOOKUP.PENDING && Date.now() - Date.parse(book.lookup_at) < STALE_LOOKUP_MS);
/** Books to look up together. Ones that were not found are left out: try those one by one, with a better title. */
export const missingDetails = () => state.books.filter((b) => ![LOOKUP.DONE, LOOKUP.NOT_FOUND].includes(b.lookup_status) && !isLookingUp(b));
export const missingCovers = () => state.books.filter((b) => b.lookup_status === LOOKUP.DONE && !b.cover_url && !isLookingUp(b));
const openSince = (b) => b.reads.find((r) => !r.finished_on)?.started_on ?? '';
/** Books you are reading, the one you started last first. */
export const reading = () => state.books.filter((b) => b.status === STATUS.READING).sort((a, b) => openSince(b).localeCompare(openSince(a)));

// ---------- changes ----------

export async function signOut() {
  await db.signOut();
  localStorage.removeItem(COPY);
}

export const addBook = ({ title, authors, status, day, language, format }) =>
  db.rpc('book_add', { p_user: db.user.id, p_title: titleCase(title), p_authors: authors, p_status: status, p_day: day, p_language: language, p_format: format });

export const setStatus = (id, status, day = today()) => db.rpc('book_set_status', { p_book: id, p_status: status, p_day: day });
export const saveRead = (book, read, started, finished) => db.rpc('book_save_read', { p_read: read, p_book: book, p_started: started, p_finished: finished });
/** Puts books in your favorites list and takes books out of it. Both are lists of book ids. */
export const setFavorites = (marked, unmarked) => db.rpc('book_set_favorites', { p_with: marked, p_without: unmarked });

/** Puts a book back on the Reading shelf. Its last read goes on: the start day stays and the finish day is removed. Returns true when there was one. */
export async function backToReading(book) {
  const [last] = book.reads; // an open read comes first
  const wasFinished = Boolean(last?.finished_on);
  if (wasFinished) await saveRead(book.id, last.id, last.started_on ?? today(), null);
  await setStatus(book.id, STATUS.READING);
  return wasFinished;
}

/** Adds a row, or changes the one with this id. */
export const saveRow = (table, id, values) => (id ? db.update(table, `id=eq.${id}`, values) : db.insert(table, values));
export const removeRow = (table, id) => db.remove(table, `id=eq.${id}`);

export async function setGoal(year, target) {
  if (target) await db.insert(TABLE.GOALS, { user_id: db.user.id, year, target }, 'user_id,year');
  else await db.remove(TABLE.GOALS, `year=eq.${year}`);
}

/** Looks up details and cover. Takes up to two minutes; the search goes on if the page is closed. */
export async function lookUp(bookId) {
  searching.add(bookId);
  try { return await db.invoke(API_FUNCTION, { bookId }); } finally { searching.delete(bookId); }
}
/** Copies a picture from the web into your account and makes it the cover. */
export const coverFromLink = (bookId, coverUrl) => db.invoke(API_FUNCTION, { bookId, coverUrl });

const GIF = { type: 'image/gif', ext: 'gif' };
const WEBP = { type: 'image/webp', ext: 'webp' };
const HEADER_BYTES = 21;
const WEBP_FLAGS_AT = 20; // the place in a WebP file that says whether it moves
const WEBP_MOVES = 0x02;
const BYTES_PER_MB = 1024 * 1024;

/** The kind of a moving picture, or null for a still one. Read from the file itself, because its name can be wrong. */
export async function movingKind(file) {
  const bytes = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const text = String.fromCharCode(...bytes);
  if (text.startsWith('GIF8')) return GIF;
  return text.startsWith('RIFF') && text.slice(8, 16) === 'WEBPVP8X' && bytes[WEBP_FLAGS_AT] & WEBP_MOVES ? WEBP : null;
}

const checkSize = (blob) => { if (blob.size > MAX_IMAGE_BYTES) throw new Error(`This picture is ${(blob.size / BYTES_PER_MB).toFixed(1)} MB. Choose one of ${MAX_IMAGE_BYTES / BYTES_PER_MB} MB or less.`); };
const store = (file, blob) => db.upload(IMAGE_BUCKET, `${db.user.id}/${file}`, blob);

/** Saves a picture in your account. Photos are made smaller; moving pictures are saved as they are, because making them smaller would stop them. */
export async function uploadImage(file) {
  const moving = await movingKind(file);
  if (moving) checkSize(file);
  const picture = moving ? new Blob([file], { type: moving.type }) : await smallerPicture(file);
  return store(`${crypto.randomUUID()}.${moving ? moving.ext : 'jpg'}`, picture);
}

/** Deletes pictures that are stored in your account. Links to other websites are left alone. */
export async function removeImages(urls) {
  for (const url of urls) {
    const path = url?.split(`/${IMAGE_BUCKET}/`)[1];
    if (path) await db.removeFile(IMAGE_BUCKET, path).catch(() => {}); // an orphaned picture does no harm
  }
}

const MAX_SIDE = 1200;
const JPEG_QUALITY = 0.85;
/** Throws when this browser can't open the file. */
export async function openPicture(file) {
  try { return await createImageBitmap(file); } catch { throw new Error(`This browser can't open "${file.name ?? 'the picture'}". Use a JPG or PNG.`); }
}
/** Draws a picture with no side longer than `side` pixels. A smaller one keeps its size. */
export function toCanvas(picture, side) {
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(picture.width * scale)), height: Math.max(1, Math.round(picture.height * scale)) });
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}
/** Turns a photo into a JPEG of at most 1200 pixels. */
async function smallerPicture(file) {
  const canvas = toCanvas(await openPicture(file), MAX_SIDE);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
}

// ---------- settings ----------

export const DEFAULT_NAME = 'Book Journal';
export const MAX_NAME = 30;
const NAME_KEY = 'book_journal_name'; // the account is shared with other apps, so the name says which one it is for
export const journalName = () => db.user?.data?.[NAME_KEY] || DEFAULT_NAME;
export const DEFAULT_FAVORITES_TITLE = 'Favorites';
const FAVORITES_TITLE_KEY = 'book_journal_favorites_title';
/** The title of the list of books you choose yourself (favorite in the database). */
export const favoritesTitle = () => db.user?.data?.[FAVORITES_TITLE_KEY] || DEFAULT_FAVORITES_TITLE;
/** An empty name or title goes back to the usual one. */
export const saveNames = (journal, favorites) => db.setUserData({ [NAME_KEY]: journal, [FAVORITES_TITLE_KEY]: favorites });

// The picture behind the book on Home and the quote on Quotes. The names are also used in style.css and for the picture files.
// Each one also dresses the rest of the app: Roses in theme-roses.css, the others in theme-charms.css.
export const BACKGROUND = { WATER: 'water', LIGHT: 'light', WATERCOLOR: 'watercolor', SILK: 'silk', FLOWERS: 'flowers', BOOK: 'book', ROSES: 'roses', EGG: 'egg', MINE: 'mine' };
export const SURPRISE = 'surprise'; // a different one each day
const BACKGROUND_KEY = 'book_journal_background';
/** My pictures needs at least one picture. */
const backgrounds = () => Object.values(BACKGROUND).filter((name) => name !== BACKGROUND.MINE || myPictures().length);
export const chosenBackground = () => {
  const saved = db.user?.data?.[BACKGROUND_KEY];
  return saved === SURPRISE || backgrounds().includes(saved) ? saved : BACKGROUND.LIGHT;
};
/** The background on the screen today. */
export const background = () => (chosenBackground() === SURPRISE ? pickOfTheDay(backgrounds(), today()) : chosenBackground());
export const chooseBackground = (name) => db.setUserData({ [BACKGROUND_KEY]: name });

// Your own pictures for the background My pictures. The list is saved with the account, so it stays short: file names and places only.
export const PLACE = { FRIEND: 'friend', CHARM: 'charm', SCENE: 'scene' };
export const MAX_PICTURES = 16;
const PICTURES_KEY = 'book_journal_pictures';
const PICTURE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', [GIF.type]: GIF.ext, [WEBP.type]: WEBP.ext };
const savedPictures = () => db.user?.data?.[PICTURES_KEY] ?? [];
/** Each one: { file, place, url }. */
export const myPictures = () => savedPictures().map((p) => ({ ...p, url: db.publicUrl(IMAGE_BUCKET, `${db.user.id}/${p.file}`) }));

/** Saves pictures, each { blob, place }, and puts the background My pictures on. All of them are saved, or none. */
export async function addPictures(pictures) {
  await db.refreshUser();
  const room = MAX_PICTURES - savedPictures().length;
  if (pictures.length > room) throw new Error(`There is room for ${room} more. You can keep ${MAX_PICTURES} pictures.`);
  for (const { blob } of pictures) checkSize(blob);
  const added = pictures.map(({ blob, place }) => ({ file: `${crypto.randomUUID()}.${PICTURE_EXT[blob.type]}`, place, blob }));
  const done = await Promise.allSettled(added.map(({ file, blob }) => store(file, blob)));
  try {
    const failed = done.find((d) => d.status === 'rejected');
    if (failed) throw failed.reason;
    await db.setUserData({ [PICTURES_KEY]: [...savedPictures(), ...added.map(({ file, place }) => ({ file, place }))], [BACKGROUND_KEY]: BACKGROUND.MINE });
  } catch (err) {
    await removeImages(done.map((d) => d.value));
    throw err;
  }
}
export async function placePicture(file, place) {
  await db.refreshUser();
  await db.setUserData({ [PICTURES_KEY]: savedPictures().map((p) => (p.file === file ? { ...p, place } : p)) });
}
export async function removePicture({ file, url }) {
  await db.refreshUser();
  await db.setUserData({ [PICTURES_KEY]: savedPictures().filter((p) => p.file !== file) });
  await removeImages([url]);
}

const HOME_QUOTE_KEY = 'book_journal_home_quote';
/** The quote you chose for Home today. Undefined when you chose none today, or when it was deleted. */
export function chosenQuote() {
  const saved = db.user?.data?.[HOME_QUOTE_KEY];
  return saved?.day === today() ? state.quotes.find((q) => q.id === saved.id) : undefined;
}
/** Puts a quote on Home for today. Without an id, Home goes back to its own pick. */
export const chooseQuote = (id) => db.setUserData({ [HOME_QUOTE_KEY]: id ? { id, day: today() } : null });

export const apiKeys = () => db.select(TABLE.KEYS, 'select=id,name,created_at,last_used_at&order=created_at,id');
export const functionUrl = (baseUrl) => `${baseUrl.replace(/\/+$/, '')}/functions/v1/${API_FUNCTION}`;

/** Notion ids already in the journal, so a second import only adds what is new. */
export const importedBefore = () => Object.fromEntries(['series', 'books', 'quotes', 'characters'].map((k) =>
  [k, new Map(raw[k].filter((r) => r.notion_id).map((r) => [r.notion_id, r.id]))]));
export const importRows = (data) => db.rpc('book_import', { p_data: data });
export const backup = () => JSON.stringify({ savedAt: new Date().toISOString(), ...raw }, null, 2);
