// Starts the app: sign-in, the menu, which page to show, and what every button does.
import { watchTips } from './charts.js';
import * as data from './data.js';
import { ensureSignedIn } from './login.js';
import { readNotionExport } from './notion-import.js';
import * as pages from './pages.js';
import { ADD_RESULT, FORMAT, KEY_HEADER, KEY_PREFIX, LANGUAGE, LOOKUP, MAX_RATING, STATUS, STATUS_LABEL, sha256Hex } from './rules.js';
import { tally, today } from './stats.js';
import { createClient } from './supa.js';
import { SHELVES, closeSheet, cover, esc, field, openSheet, select, showDay, splitList, suggestions, toast } from './ui.js';
import { readZip } from './zip.js';

const { TABLE, state, bookById } = data;
const config = window.BOOK_SUPABASE; // written into index.html by scripts/build.js
const THEME = 'book:theme';
const POLL_MS = 8000;
const LOOKUPS_AT_ONCE = 2;
const FAILURES_BEFORE_STOP = 3;
const REDRAW_EVERY = 6; // books
const UNAUTHORIZED = 401;
const KEY_BYTES = 24;

const $main = document.getElementById('main');
const $nav = document.getElementById('nav');
const $sheet = document.getElementById('sheet');
let db;

// ---------- menu and pages ----------

const MENU = [['', '🏠', 'Home'], ['library', '📚', 'Library'], null, ['stats', '📊', 'Stats'], ['more', '🌸', 'More']];
const PAGES = {
  '': pages.home, library: pages.library, author: pages.author, stats: pages.stats, calendar: pages.calendar, more: pages.more, quotes: pages.quotes,
  series: pages.series, characters: pages.characters, languages: pages.languages, repeats: pages.repeats, settings: () => pages.settings({ email: db.user.email, theme: localStorage.getItem(THEME) ?? '', bulk: bulk?.html }),
};
const MENU_OF = { book: 'library', author: 'library', calendar: 'stats', quotes: 'more', series: 'more', characters: 'more', languages: 'more', repeats: 'more', settings: 'more' };

function where() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [page, id] = path.split('/');
  return { page, id, params: new URLSearchParams(query) };
}

function draw() {
  const { page, id, params } = where();
  const current = MENU_OF[page] ?? page;
  $nav.hidden = false;
  $nav.innerHTML = MENU.map((m) => (m ? `<a href="#/${m[0]}" ${m[0] === current ? 'aria-current="page"' : ''}><span>${m[1]}</span>${m[2]}</a>` : '<button data-do="add" aria-label="Add a book">＋</button>')).join('');
  $main.innerHTML = (state.offline ? '<p class="notice">📴 You are offline. This is the last saved copy.</p>' : '')
    + (page === 'book' ? pages.book(id) : (PAGES[page] ?? pages.home)(params));
  if (page === 'settings') drawKeys();
  watchLookups();
}

/** Reloads from the account and redraws, keeping your place on the page. */
async function reload() {
  await data.refresh();
  const y = scrollY;
  draw();
  scrollTo(0, y);
}

/** Redrawing while you type would take the text away. */
const canRedraw = () => !$sheet.open && !document.hidden && !$main.contains(document.activeElement);

let pollTimer;
/** While a lookup is running, checks now and then whether it is done. */
function watchLookups() {
  clearTimeout(pollTimer);
  if (bulk || !state.books.some(data.isLookingUp)) return;
  pollTimer = setTimeout(async () => {
    if (canRedraw()) await run(reload);
    else watchLookups();
  }, POLL_MS);
}

/** Runs an action and shows the reason when it fails. Returns false then. */
async function run(work) {
  try {
    await work();
    return true;
  } catch (err) {
    if (err.status === UNAUTHORIZED && !db.user) { location.reload(); return false; }
    toast(err.status ? err.message : navigator.onLine ? err.message : 'You are offline. Try again when you have internet.', true);
    return false;
  }
}

// ---------- forms ----------

const known = (key) => tally(state.books.flatMap((b) => b[key] ?? [])).map(([v]) => v);
const languageList = () => suggestions('languages', [...new Set([...Object.values(LANGUAGE), ...known('language')])]);
const formats = [['', '–'], ...Object.values(FORMAT).map((f) => [f, f])];
const bookOptions = (empty) => [['', empty], ...state.books.toSorted((a, b) => a.title.localeCompare(b.title, 'vi')).map((b) => [b.id, b.language ? `${b.title} (${b.language})` : b.title])];
const buttons = (remove = '') => `<footer>${remove}<button class="btn primary">Save</button></footer>`;
const deleteButton = (table, id, what) => (id ? `<button type="button" class="btn danger" data-do="delete" data-table="${table}" data-id="${id}" data-what="${esc(what)}">Delete</button>` : '');
const ratingField = (value) => field(`Rating (0 to ${MAX_RATING})`, 'rating', { value: value ?? '', type: 'number', attrs: `min="0" max="${MAX_RATING}" step="0.25" inputmode="decimal"` });
const form = (name, id, body) => `<form data-form="${name}" data-id="${id ?? ''}">${body}</form>`;

const orNull = (v) => v.trim() || null;
const numberOrNull = (v) => (v === '' ? null : Number(v));

function addSheet() {
  openSheet('Add a book', form('add', '', `
    ${field('Title', 'title', { required: true, attrs: 'autocomplete="off"' })}
    ${field('Author', 'authors', { attrs: 'list="authors" autocomplete="off"', hint: 'Leave it empty and the lookup fills it in.' })}${suggestions('authors', known('authors'))}
    ${select('Shelf', 'status', SHELVES.filter(([s]) => s !== STATUS.STOPPED), STATUS.READING, { required: true })}
    ${field('Date', 'day', { type: 'date', value: today(), required: true, attrs: `max="${today()}"`, hint: 'The day you started or finished it. Not used for "To be read".' })}
    <div class="pair">${field('Language', 'language', { attrs: 'list="languages"' })}${languageList()}${select('Format', 'format', formats)}</div>${buttons()}`));
}

function finishSheet(book) {
  openSheet(`Finished "${book.title}"`, form('finish', book.id, `
    ${field('Finished on', 'day', { type: 'date', value: today(), required: true, attrs: `max="${today()}" ${book.reads[0]?.started_on && !book.reads[0].finished_on ? `min="${book.reads[0].started_on}"` : ''}` })}
    ${ratingField(book.rating)}${buttons()}`));
}

function editSheet(b) {
  const twin = b.work_id && state.books.find((x) => x.work_id === b.work_id && x.id !== b.id);
  openSheet('Edit', form('edit', b.id, `
    ${field('Title', 'title', { value: b.title, required: true })}
    ${field('Authors', 'authors', { value: b.authors.join(', '), hint: 'Put a comma between names.' })}
    <div class="pair">${ratingField(b.rating)}${select('Format', 'format', formats, b.format)}</div>
    ${field('Genres', 'genres', { value: b.genres.join(', ') })}
    ${field('Main characters', 'main_characters', { value: b.main_characters.join(', ') })}
    <div class="pair">${field('Language', 'language', { value: b.language, attrs: 'list="languages"' })}${languageList()}${field('Pages', 'pages', { value: b.pages, type: 'number', attrs: 'min="1" step="1"' })}</div>
    <div class="pair">${select('Series', 'series_id', [['', '–'], ...state.series.map((s) => [s.id, s.name])], b.series_id)}${field('Number in the series', 'series_no', { value: b.series_no, type: 'number', attrs: 'min="0" step="0.5"' })}</div>
    <div class="pair">${field('Original title', 'original_title', { value: b.original_title })}${field('Original language', 'original_language', { value: b.original_language })}</div>
    ${field('First published (year)', 'release_year', { value: b.release_year, type: 'number', attrs: 'step="1"' })}
    ${select('Same story as', 'twin', bookOptions('–').filter(([id]) => id !== b.id), twin?.id)}
    <label class="check"><input type="checkbox" name="read_before" ${b.read_before ? 'checked' : ''}> I had read this before the dates in this journal</label>
    ${field('About', 'description', { value: b.description, type: 'textarea' })}
    ${field('My notes', 'notes', { value: b.notes, type: 'textarea' })}
    ${buttons(deleteButton(TABLE.BOOKS, b.id, `"${b.title}" with its dates`))}`));
}

function readSheet(book, read) {
  openSheet('Dates', form('read', book.id, `<input type="hidden" name="read" value="${read?.id ?? ''}">
    ${field('Started', 'started', { type: 'date', value: read?.started_on, attrs: `max="${today()}"` })}
    ${field('Finished', 'finished', { type: 'date', value: read?.finished_on, attrs: `max="${today()}"`, hint: 'Empty while you are still reading.' })}
    ${buttons(deleteButton(TABLE.READS, read?.id, 'these dates'))}`));
}

function quoteSheet(q, bookId) {
  openSheet(q ? 'Edit the quote' : 'Add a quote', form('quote', q?.id, `
    ${field('Quote', 'quote', { value: q?.quote, type: 'textarea', required: true })}
    ${select('Book', 'book_id', bookOptions('–'), q?.book_id ?? bookId)}
    ${field('Who says it', 'character_name', { value: q?.character_name })}
    <div class="pair">${field('Chapter', 'chapter', { value: q?.chapter })}${field('Page or location', 'page', { value: q?.page })}</div>
    ${buttons(deleteButton(TABLE.QUOTES, q?.id, 'this quote'))}`));
}

function seriesSheet(s) {
  openSheet(s ? 'Edit the series' : 'Add a series', form('series', s?.id, `
    ${field('Name', 'name', { value: s?.name, required: true })}
    ${field('How many books it has', 'total', { value: s?.total, type: 'number', attrs: 'min="1" step="1"' })}
    ${buttons(deleteButton(TABLE.SERIES, s?.id, 'this series. The books stay'))}`));
}

function characterSheet(c) {
  openSheet(c ? c.name : 'Add a character', form('character', c?.id, `
    ${c?.image_url ? `<img class="portrait" src="${esc(c.image_url)}" alt="">` : ''}
    ${field('Name', 'name', { value: c?.name, required: true })}
    ${select('Book', 'book_id', bookOptions('–'), c?.book_id)}
    ${field('Picture', 'picture', { type: 'file', attrs: 'accept="image/*"' })}
    ${field('Why I like them', 'notes', { value: c?.notes, type: 'textarea' })}
    ${buttons(deleteButton(TABLE.CHARACTERS, c?.id, 'this character'))}`));
}

function coverSheet(b) {
  openSheet('Cover', `
    ${b.cover_options.length ? `<h3>Found by the lookup</h3><div class="options">${b.cover_options.map((url) => `<button data-do="use-cover" data-id="${b.id}" data-url="${esc(url)}"><img src="${esc(url)}" alt="Use this cover" referrerpolicy="no-referrer"></button>`).join('')}</div>` : ''}
    <label class="btn">Upload a picture<input type="file" accept="image/*" hidden data-do-change="cover-file" data-id="${b.id}"></label>
    ${form('cover', b.id, `${field('Link to a picture', 'url', { type: 'url', required: true, attrs: 'placeholder="https://…"' })}${buttons(b.cover_url ? `<button type="button" class="btn danger" data-do="remove-cover" data-id="${b.id}">Remove the cover</button>` : '')}`)}`);
}

const goalSheet = (year) => openSheet(`Goal for ${year}`, form('goal', year, `${field('Books to finish', 'target', { type: 'number', value: state.goals.find((g) => g.year === Number(year))?.target, attrs: 'min="1" step="1"', hint: 'Leave it empty for no goal.' })}${buttons()}`));

/** Puts a book in the same story as another one, or takes it out. */
async function storyOf(book, twinId) {
  const twin = twinId && bookById(twinId);
  if (!twin) return null;
  if (twin.work_id) return twin.work_id;
  const id = book.work_id ?? crypto.randomUUID();
  await data.saveRow(TABLE.BOOKS, twin.id, { work_id: id });
  return id;
}

const FORMS = {
  async add(f) {
    const added = await data.addBook({ title: f.title, authors: splitList(f.authors), status: f.status, day: f.day, language: orNull(f.language), format: orNull(f.format) });
    if (added.result === ADD_RESULT.ADDED) startLookup(added.id);
    toast({ [ADD_RESULT.ADDED]: `Added to ${STATUS_LABEL[f.status]}`, [ADD_RESULT.MOVED]: `Already in your journal. Moved to ${STATUS_LABEL[f.status]}`, [ADD_RESULT.UNCHANGED]: 'Already in your journal' }[added.result]);
    location.hash = `#/book/${added.id}`;
  },
  async finish(f, id) {
    await data.setStatus(id, STATUS.FINISHED, f.day);
    await data.saveRow(TABLE.BOOKS, id, { rating: numberOrNull(f.rating) });
    toast('🎉 Finished!');
  },
  async edit(f, id) {
    await data.saveRow(TABLE.BOOKS, id, {
      title: f.title.trim(), authors: splitList(f.authors), rating: numberOrNull(f.rating), format: orNull(f.format), genres: splitList(f.genres), main_characters: splitList(f.main_characters),
      language: orNull(f.language), pages: numberOrNull(f.pages), series_id: orNull(f.series_id), series_no: numberOrNull(f.series_no), original_title: orNull(f.original_title), original_language: orNull(f.original_language),
      release_year: numberOrNull(f.release_year), work_id: await storyOf(bookById(id), f.twin), read_before: f.read_before === 'on', description: orNull(f.description), notes: f.notes.trim(),
    });
  },
  async read(f, id) {
    if (!f.started && !f.finished) throw new Error('Fill in at least one date.');
    if (f.started && f.finished && f.finished < f.started) throw new Error('The finish date is before the start date.');
    if (!f.finished && bookById(id).reads.some((r) => !r.finished_on && r.id !== f.read)) throw new Error('You are already reading this book. Finish that read first.');
    await data.saveRead(id, orNull(f.read), orNull(f.started), orNull(f.finished));
  },
  quote: (f, id) => data.saveRow(TABLE.QUOTES, id, { quote: f.quote.trim(), book_id: orNull(f.book_id), character_name: orNull(f.character_name), chapter: orNull(f.chapter), page: orNull(f.page) }),
  series: (f, id) => data.saveRow(TABLE.SERIES, id, { name: f.name.trim(), total: numberOrNull(f.total) }),
  async character(f, id) {
    const values = { name: f.name.trim(), book_id: orNull(f.book_id), notes: f.notes.trim() };
    if (f.picture.size) values.image_url = await data.uploadImage(f.picture);
    const before = state.characters.find((c) => c.id === id);
    await data.saveRow(TABLE.CHARACTERS, id, values);
    if (values.image_url) await data.removeImages([before?.image_url]);
  },
  async cover(f, id) { await changeCover(id, () => data.coverFromLink(id, f.url.trim())); },
  goal: (f, year) => data.setGoal(Number(year), numberOrNull(f.target)),
  async key(f) {
    const secret = KEY_PREFIX + [...crypto.getRandomValues(new Uint8Array(KEY_BYTES))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await data.saveRow(TABLE.KEYS, null, { name: f.name.trim(), key_hash: await sha256Hex(secret), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    showKey(secret);
    return true; // keep the sheet open: the key is shown only once
  },
};

/** Changes a cover, then deletes the old picture. */
async function changeCover(id, work) {
  const before = bookById(id).cover_url;
  await work();
  await data.removeImages([before]);
}

// ---------- lookups ----------

/** Starts a lookup without waiting for it. The page follows along by itself. */
function startLookup(id) {
  data.lookUp(id).then(() => run(reload), (err) => { toast(`No automatic details: ${err.message}`, true); draw(); });
}

let bulk = null;
/** Looks up a list of books, two at a time, and shows how far it is. */
async function lookUpAll(queue) {
  const total = queue.length;
  let done = 0, failed = 0, inARow = 0, reason = '';
  bulk = { stop: false };
  const show = () => {
    bulk.html = `<p>${done} of ${total} done. Keep this page open.</p><div class="meter"><i style="width:${(done / total) * 100}%"></i></div><button class="btn" data-do="stop-bulk">Stop</button>`;
    const el = document.getElementById('bulk');
    if (el) el.innerHTML = bulk.html;
  };
  show();
  const worker = async () => {
    while (queue.length && !bulk.stop) {
      const book = queue.shift();
      let ok = false;
      try {
        ok = (await data.lookUp(book.id)).status !== LOOKUP.FAILED;
      } catch (err) { reason = err.message; }
      done++;
      if (ok) inARow = 0;
      else { failed++; if (++inARow >= FAILURES_BEFORE_STOP) bulk.stop = true; }
      show();
      if (done % REDRAW_EVERY === 0 && canRedraw()) await run(reload);
    }
  };
  await Promise.all(Array.from({ length: LOOKUPS_AT_ONCE }, worker));
  bulk = null;
  await run(reload);
  if (failed) reason ||= state.books.find((b) => b.lookup_status === LOOKUP.FAILED)?.lookup_error ?? '';
  toast(failed ? `${done - failed} looked up, ${failed} failed. ${reason}` : `✨ ${done} books looked up`, failed > 0);
}

// ---------- import ----------

let pendingImport;
async function previewImport(file) {
  const box = document.getElementById('import');
  box.textContent = 'Reading the file…';
  try {
    const found = await readNotionExport(await readZip(await file.arrayBuffer()), data.importedBefore());
    const { data: rows, photos, skipped, warnings } = found;
    const total = rows.books.length + rows.series.length + rows.quotes.length + rows.characters.length;
    pendingImport = found;
    box.innerHTML = `<ul>${[['books', rows.books], ['series', rows.series], ['quotes', rows.quotes], ['favorite characters', rows.characters], ['photos', photos]].map(([name, list]) => `<li><b>${list.length}</b> new ${name}</li>`).join('')}</ul>
      ${skipped ? `<p>${skipped} entries are already in your journal and stay as they are.</p>` : ''}
      ${warnings.length ? `<p>Please check:</p><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      ${total ? '<button class="btn primary" data-do="import-now">Import</button>' : '<p>Nothing new to import.</p>'}`;
  } catch (err) {
    box.textContent = err.message;
  }
}

async function importNow() {
  const { data: rows, photos } = pendingImport;
  const problems = [];
  for (const { book: id, file } of photos) {
    const book = rows.books.find((b) => b.id === id);
    try {
      book.photos.push(await data.uploadImage(new File([await file.bytes()], file.name.split('/').pop())));
    } catch (err) { problems.push(`A photo of "${book.title}" was left out. ${err.message}`); }
  }
  await data.importRows(rows);
  pendingImport = null;
  await reload();
  document.getElementById('import').innerHTML = `<p>🎉 Imported ${rows.books.length} books.</p>${problems.map((p) => `<p>${esc(p)}</p>`).join('')}`;
}

// ---------- keys for Shortcuts ----------

async function drawKeys() {
  await run(async () => {
    const keys = await data.apiKeys();
    const el = document.getElementById('keys');
    if (el) el.innerHTML = keys.length ? `<ul class="list">${keys.map((k) => `<li><span><strong>${esc(k.name)}</strong><small>${k.last_used_at ? `Last used ${showDay(k.last_used_at.slice(0, 10))}` : 'Never used'}</small></span><button class="btn danger" data-do="delete" data-table="${TABLE.KEYS}" data-id="${k.id}" data-what="this key. Shortcuts that use it stop working">Delete</button></li>`).join('')}</ul>` : '';
  });
}

function showKey(secret) {
  const copy = (label, value) => `<div class="field"><label>${label}</label><div class="row"><code>${esc(value)}</code><button class="btn" data-do="copy" data-text="${esc(value)}">Copy</button></div></div>`;
  openSheet('Your new key', `<p>Copy it now: it is shown only this once.</p>${copy('Key', secret)}${copy('Header name', KEY_HEADER)}${copy('Address (URL)', data.functionUrl(config.url))}
    <h3>The Shortcut</h3><ol><li>Add <b>Ask for Input</b>: "Which book?"</li><li>Add <b>Get Contents of URL</b> and paste the address.</li><li>Method: <b>POST</b>. Under Headers add the header name above, with the key as its value.</li>
    <li>Request Body: <b>JSON</b>. Add the text fields <b>title</b> = Provided Input and <b>status</b> = reading (or: to read, finished).</li><li>Add <b>Get Dictionary Value</b> for <b>message</b>, then <b>Show Notification</b>.</li></ol>
    <p>You can also send author, language, format, rating and date (2026-12-18).</p>`);
}

// ---------- buttons ----------

const theBook = (el) => bookById(el.dataset.id);
const saving = async (work) => { await work(); await reload(); };

/** What buttons do, by their data-do name. */
const ACTIONS = {
  close: closeSheet,
  add: addSheet,
  finish: (el) => finishSheet(theBook(el)),
  edit: (el) => editSheet(theBook(el)),
  cover: (el) => coverSheet(theBook(el)),
  goal: (el) => goalSheet(el.dataset.id),
  'edit-read': (el) => readSheet(theBook(el), theBook(el).reads.find((r) => r.id === el.dataset.read)),
  'edit-quote': (el) => quoteSheet(state.quotes.find((q) => q.id === el.dataset.id), el.dataset.book),
  'edit-series': (el) => seriesSheet(state.series.find((s) => s.id === el.dataset.id)),
  'edit-character': (el) => characterSheet(state.characters.find((c) => c.id === el.dataset.id)),
  start: (el) => saving(() => data.setStatus(el.dataset.id, STATUS.READING)),
  shuffle() {
    const list = state.books.filter((b) => b.status === STATUS.TBR);
    const b = list[Math.floor(Math.random() * list.length)];
    openSheet('🎲 How about…', `<div class="center">${cover(b, 'large')}<h3>${esc(b.title)}</h3><p>${esc(b.authors.join(', '))}</p>
      <div class="row"><button class="btn primary" data-do="start-pick" data-id="${b.id}">Start reading</button><button class="btn" data-do="shuffle">Another</button></div></div>`);
  },
  async 'start-pick'(el) { await saving(() => data.setStatus(el.dataset.id, STATUS.READING)); closeSheet(); },
  heart: (el) => saving(() => data.saveRow(TABLE.BOOKS, el.dataset.id, { favorite: !theBook(el).favorite })),
  'look-up'(el) { startLookup(el.dataset.id); draw(); },
  async 'use-cover'(el) { await saving(() => changeCover(el.dataset.id, () => data.coverFromLink(el.dataset.id, el.dataset.url))); closeSheet(); },
  async 'remove-cover'(el) { await saving(() => changeCover(el.dataset.id, () => data.saveRow(TABLE.BOOKS, el.dataset.id, { cover_url: null }))); closeSheet(); },
  async 'remove-photo'(el) {
    if (!confirm('Delete this photo?')) return;
    await saving(() => data.saveRow(TABLE.BOOKS, el.dataset.id, { photos: theBook(el).photos.filter((p) => p !== el.dataset.url) }));
    await data.removeImages([el.dataset.url]);
  },
  async delete(el) {
    const { table, id, what } = el.dataset;
    if (!confirm(`Delete ${what}?`)) return;
    const book = table === TABLE.BOOKS ? bookById(id) : null;
    const person = table === TABLE.CHARACTERS ? state.characters.find((c) => c.id === id) : null;
    await data.removeRow(table, id);
    await data.removeImages([book?.cover_url, ...(book?.photos ?? []), person?.image_url]);
    closeSheet();
    if (book) location.hash = '#/library';
    await reload();
  },
  bulk: () => lookUpAll(data.missingDetails()),
  'bulk-covers': () => lookUpAll(data.missingCovers()),
  'stop-bulk': () => { bulk.stop = true; toast('Stopping after the books that are being looked up now.'); },
  'import-now': importNow,
  'new-key': () => openSheet('New key', form('key', '', `${field('Name', 'name', { value: 'iPhone', required: true })}${buttons()}`)),
  async copy(el) { await navigator.clipboard.writeText(el.dataset.text); toast('Copied'); },
  backup() {
    const url = URL.createObjectURL(new Blob([data.backup()], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `book-journal-${today()}.json` }).click();
    URL.revokeObjectURL(url);
  },
  async 'sign-out'() { await data.signOut(); location.reload(); },
};

/** What selects and file pickers do, by their data-do-change name. */
const CHANGES = {
  shelf(el) {
    if (el.value !== STATUS.FINISHED) return saving(() => data.setStatus(el.dataset.id, el.value));
    el.value = theBook(el).status; // the shelf changes when you save the date
    return finishSheet(theBook(el));
  },
  photo: (el) => saving(async () => data.saveRow(TABLE.BOOKS, el.dataset.id, { photos: [...theBook(el).photos, await data.uploadImage(el.files[0])] })),
  async 'cover-file'(el) {
    await saving(() => changeCover(el.dataset.id, async () => data.saveRow(TABLE.BOOKS, el.dataset.id, { cover_url: await data.uploadImage(el.files[0]) })));
    closeSheet();
  },
  import: (el) => previewImport(el.files[0]),
  theme(el) {
    if (el.value) localStorage.setItem(THEME, el.value); else localStorage.removeItem(THEME);
    document.documentElement.dataset.theme = el.value;
  },
};

function filterLibrary(el) {
  const { params } = where();
  if (el.value) params.set(el.dataset.filter, el.value); else params.delete(el.dataset.filter);
  history.replaceState(null, '', `#/library?${params}`);
  document.getElementById('results').innerHTML = pages.libraryResults(params);
}

async function press(el) {
  el.disabled = true; // no second tap while it is working
  await run(() => ACTIONS[el.dataset.do](el));
  el.disabled = false;
}

function listen() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (el) press(el);
    else if (e.target === $sheet) closeSheet(); // a tap next to the sheet
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('blockquote[data-do]')) press(e.target);
  });
  document.addEventListener('input', (e) => { if (e.target.dataset.filter) filterLibrary(e.target); });
  document.addEventListener('change', (e) => {
    const name = e.target.dataset.doChange;
    if (name && (e.target.type !== 'file' || e.target.files.length)) run(() => CHANGES[name](e.target));
  });
  document.addEventListener('submit', async (e) => {
    const { form: name, id } = e.target.dataset;
    if (!name) return;
    e.preventDefault();
    const button = e.target.querySelector('footer .primary');
    button.disabled = true;
    await run(async () => {
      const keepOpen = await FORMS[name](Object.fromEntries(new FormData(e.target)), id);
      if (keepOpen !== true) closeSheet();
      await reload();
    });
    button.disabled = false;
  });
  addEventListener('hashchange', () => { draw(); scrollTo(0, 0); });
  // Coming back to the app shows what a Shortcut or another device added.
  document.addEventListener('visibilitychange', () => { if (canRedraw()) run(reload); });
}

async function start() {
  if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {}); // only needed offline
  if (!config) {
    $main.innerHTML = '<p class="notice">This site is not connected to Supabase yet. Fill in supabase.config.json and build it again.</p>';
    return;
  }
  db = createClient({ ...config, storage: data.sessionStorage });
  await ensureSignedIn(db);
  data.connect(db);
  watchTips();
  listen();
  if (state.books.length) draw(); // the saved copy first, then the newest
  if (!await run(reload)) draw();
}

start();
