// Names and rules shared by the website, the API function and the command line scripts.

export const STATUS = { TBR: 'tbr', READING: 'reading', FINISHED: 'finished', STOPPED: 'stopped' };
export const STATUS_LABEL = {
  [STATUS.READING]: 'Reading',
  [STATUS.TBR]: 'To be read',
  [STATUS.FINISHED]: 'Finished',
  [STATUS.STOPPED]: 'Stopped',
};
export const FORMAT = { AUDIOBOOK: 'Audiobook', DIGITAL: 'Digital', PHYSICAL: 'Physical' };
export const LANGUAGE = { VIETNAMESE: 'Tiếng Việt', ENGLISH: 'English' };
export const MAX_RATING = 10;

export const LOOKUP = { NONE: 'none', PENDING: 'pending', DONE: 'done', NOT_FOUND: 'not_found', FAILED: 'failed' };
export const IMAGE_BUCKET = 'book-images';
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // the same limit as the bucket in schema.sql
export const API_FUNCTION = 'book-api';
export const KEY_HEADER = 'x-book-key';
export const KEY_PREFIX = 'bk_';

/** What the function answers after adding a book (book_add in schema.sql). */
export const ADD_RESULT = { ADDED: 'added', MOVED: 'moved', UNCHANGED: 'unchanged' };

/** Details a lookup can fill in: [column, name in the lookup's answer]. */
export const LOOKUP_FIELDS = [
  ['authors', 'authors'],
  ['language', 'language'],
  ['genres', 'genres'],
  ['main_characters', 'mainCharacters'],
  ['pages', 'pages'],
  ['release_year', 'releaseYear'],
  ['original_language', 'originalLanguage'],
  ['original_title', 'originalTitle'],
  ['description', 'description'],
];

export const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' ? !v.trim() : Array.isArray(v) && !v.length);

/** Same text apart from capitals, spaces at the ends and how accents are stored. */
export const sameText = (a, b) => fold(a) === fold(b);
const fold = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase();

/** Short English words that stay small in the middle of a title. */
const SMALL_WORDS = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'of', 'in', 'on', 'at', 'to', 'for', 'by', 'from', 'with', 'as']);

/**
 * Capitalizes a title: "animal farm" becomes "Animal Farm". Only words in small letters change, so "iPhone" stays.
 * A title with accents, such as a Vietnamese one, gets a capital on every word: "an" in "Trường An" is not the English "an".
 */
export function titleCase(title) {
  const accented = /[^\p{ASCII}\P{L}]|\p{M}/u.test(title);
  return title.replace(/[\p{L}\p{M}\p{N}'’]+/gu, (word, at) => {
    if (word !== word.toLowerCase()) return word;
    const starts = /(^|[:.?!(–—]|\s-\s)[\s"“‘]*$/u.test(title.slice(0, at));
    const ends = !/[\p{L}\p{N}]/u.test(title.slice(at + word.length));
    if (SMALL_WORDS.has(word) && !accented && !starts && !ends) return word;
    return word.replace(/\p{L}/u, (letter, i) => (/\p{N}/u.test(word.slice(0, i)) ? letter : letter.toUpperCase()));
  });
}

/** The columns to change after a lookup. Only empty ones: what you typed yourself is never replaced. */
export function lookupPatch(book, found, seriesList) {
  const patch = {};
  for (const [column, name] of LOOKUP_FIELDS) {
    if (isBlank(book[column]) && !isBlank(found[name])) patch[column] = found[name];
  }
  const series = found.seriesName && seriesList.find((s) => sameText(s.name, found.seriesName));
  if (series) {
    if (!book.series_id) patch.series_id = series.id;
    // The number only counts for the series the book is in.
    if ((book.series_id ?? series.id) === series.id && isBlank(book.series_no) && !isBlank(found.seriesNumber)) patch.series_no = found.seriesNumber;
  }
  return patch;
}

/** SHA-256 as hex. Used for Shortcut keys, so the key itself is never stored. */
export async function sha256Hex(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
