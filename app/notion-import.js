// Turns a Notion "Markdown & CSV" export of the Reading Journal into rows for the database.
// Every Notion page is one .md file: its name ends with the page's id, the first line is the title,
// then come the properties ("Author: Kristin Hannah"), then the text of the page.
import { STATUS, sameText } from './rules.js';

const FOLDER = { BOOKS: 'Library', QUOTES: 'Quotes', SERIES: 'Series', CHARACTERS: 'Favorite Characters', LANGUAGES: 'Multi-Language Reads', REPEATS: 'Repeat Reads' };
const STATUS_FROM_NOTION = { 'To be Read': STATUS.TBR, Reading: STATUS.READING, Finished: STATUS.FINISHED };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAGE_FILE = /([^/]+)\/[^/]*\b([0-9a-f]{32})\.md$/;

const listOf = (v) => [...new Set((v || '').split(',').map((x) => x.trim()).filter(Boolean))];
const numberOf = (v) => (v ? Number(v) : null);
const textOf = (v) => v?.trim() || null;
/** Ids of the pages a relation points to: "Malice (../Library/Malice%202f12….md), …". */
const linksOf = (v) => [...(v || '').matchAll(/([0-9a-f]{32})\.md\)/g)].map((m) => m[1]);

function dayOf(value) {
  const [, month, day, year] = value.match(/^(\w+) (\d+), (\d{4})$/) || [];
  const index = MONTHS.indexOf(month);
  if (index < 0) throw new Error(`I can't read the date "${value}".`);
  return `${year}-${String(index + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function parsePage(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const title = lines[0].replace(/^# /, '').trim();
  const props = {};
  let i = 1;
  while (i < lines.length && !lines[i].trim()) i++;
  // The properties end at the first empty line. After that a line like "My thoughts: good" is your own text.
  for (; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Z][\w /-]*): (.*)$/);
    if (!m) break;
    props[m[1]] = m[2];
  }
  return { title, props, body: lines.slice(i).join('\n').trim() };
}

/** Splits a page's text into its pictures (paths inside the zip) and the rest. */
function splitBody(body, folder) {
  const photos = [];
  const notes = body.replace(/!\[[^\]]*\]\(([^)]+)\)/g, (all, link) => {
    if (/^https?:/.test(link)) return all;
    photos.push(`${folder}/${decodeURIComponent(link)}`);
    return '';
  });
  return { photos, notes: notes.trim() };
}

async function readPages(files) {
  const pages = Object.fromEntries(Object.values(FOLDER).map((f) => [f, []]));
  for (const file of files) {
    const [, folder, id] = file.name.match(PAGE_FILE) || [];
    if (!pages[folder]) continue;
    const page = parsePage(new TextDecoder().decode(await file.bytes()));
    pages[folder].push({ id, folder: file.name.slice(0, file.name.lastIndexOf('/')), ...page });
  }
  for (const list of Object.values(pages)) list.sort((a, b) => (a.id < b.id ? -1 : 1)); // the same order every time
  return pages;
}

/**
 * Reads the export and compares it with what is already in the journal.
 * `known` has the Notion ids of rows imported before: { series, books, quotes, characters }, each a Map of notion id -> row id.
 * Returns { data, photos, skipped, warnings }. `photos` lists the pictures to upload first: [{ book, file }].
 */
export async function readNotionExport(files, known) {
  const pages = await readPages(files);
  if (!pages[FOLDER.BOOKS].length) throw new Error('I found no books in this file. Export the "Reading Journal" page as Markdown & CSV, with subpages.');
  const warnings = [];
  const data = { series: [], books: [], reads: [], quotes: [], characters: [] };
  const photos = [];
  let skipped = 0;

  // Gives every page a row id. Pages imported before keep theirs and are not imported again.
  const rowIds = {};
  const take = (kind, list) => {
    rowIds[kind] = new Map(known[kind]);
    return list.filter((p) => {
      if (known[kind].has(p.id)) { skipped++; return false; }
      rowIds[kind].set(p.id, crypto.randomUUID());
      return true;
    });
  };
  const rowId = (kind, notionId) => rowIds[kind].get(notionId) ?? null;

  // The same to-read entry twice, with the same details, is one book.
  const sameEntry = (p, q) => sameText(p.title, q.title) && !p.body && !q.body && JSON.stringify(p.props) === JSON.stringify(q.props);
  const books = pages[FOLDER.BOOKS].filter((p, i, all) => {
    const twin = STATUS_FROM_NOTION[p.props.Status] === STATUS.TBR && all.slice(0, i).some((q) => sameEntry(p, q));
    if (twin) warnings.push(`"${p.title}" is on your to-read list twice. I kept one.`);
    return !twin;
  });

  for (const p of take('series', pages[FOLDER.SERIES])) {
    data.series.push({
      id: rowId('series', p.id), notion_id: p.id, name: p.title, total: numberOf(p.props.Total),
      language: textOf(p.props.Language), authors: listOf(p.props.Author),
    });
  }

  const work = new Map(); // book's Notion id -> { work_id, original_language }
  for (const p of pages[FOLDER.LANGUAGES]) {
    const shared = { work_id: crypto.randomUUID(), original_language: textOf(p.props['Original Language']) };
    for (const id of linksOf(p.props.Titles)) work.set(id, shared);
  }
  const repeats = new Set(pages[FOLDER.REPEATS].flatMap((p) => linksOf(p.props.Titles)));

  for (const p of take('books', books)) {
    const id = rowId('books', p.id);
    const status = STATUS_FROM_NOTION[p.props.Status];
    if (!status) throw new Error(`"${p.title}" has a status I don't know: ${p.props.Status}`);
    const body = splitBody(p.body, p.folder);
    for (const path of body.photos) {
      const file = files.find((f) => f.name.normalize('NFC') === path.normalize('NFC'));
      if (file) photos.push({ book: id, file });
      else warnings.push(`A picture in "${p.title}" is missing from the export.`);
    }
    data.books.push({
      id, notion_id: p.id, title: p.title, authors: listOf(p.props.Author), status,
      language: textOf(p.props.Language), format: textOf(p.props.Format), rating: numberOf(p.props.Rating),
      genres: listOf(p.props.Genre), main_characters: listOf(p.props['Main Characters']),
      pages: numberOf(p.props['Total Pages']), release_year: numberOf(p.props['Release Year']),
      series_id: rowId('series', linksOf(p.props.Series)[0]),
      work_id: work.get(p.id)?.work_id ?? null, original_language: work.get(p.id)?.original_language ?? null,
      read_before: repeats.has(p.id), notes: body.notes, photos: [],
    });

    if (!p.props.Dates) continue;
    const [first, last] = p.props.Dates.split(' → ').map(dayOf);
    if (status === STATUS.FINISHED) data.reads.push({ book_id: id, started_on: last ? first : null, finished_on: last ?? first });
    else if (status === STATUS.READING) data.reads.push({ book_id: id, started_on: first, finished_on: null });
    else warnings.push(`"${p.title}" is on your to-read list but has a date (${p.props.Dates}). I left the date out.`);
  }

  for (const p of take('quotes', pages[FOLDER.QUOTES])) {
    data.quotes.push({
      notion_id: p.id, book_id: rowId('books', linksOf(p.props['My Library'])[0]), quote: p.title,
      character_name: textOf(p.props.Character), chapter: textOf(p.props.Chapter), page: textOf(p.props['Page/Location']),
    });
  }
  for (const p of take('characters', pages[FOLDER.CHARACTERS])) {
    data.characters.push({ notion_id: p.id, book_id: rowId('books', linksOf(p.props.Book)[0]), name: p.title });
  }
  return { data, photos, skipped, warnings };
}
