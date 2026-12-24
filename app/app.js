// Starts the app: sign-in, the menu, which page to show, and what every button does.
import { watchTips } from './charts.js';
import * as data from './data.js';
import { ensureSignedIn } from './login.js';
import { readPicture } from './my-pictures.js';
import { readNotionExport } from './notion-import.js';
import * as pages from './pages.js';
import { ADD_RESULT, FORMAT, KEY_HEADER, KEY_PREFIX, LANGUAGE, LOOKUP, MAX_RATING, STATUS, STATUS_LABEL, sameText, sha256Hex } from './rules.js';
import { tally, today } from './stats.js';
import { createClient } from './supa.js';
import { arrow, ask, choice, closeSheet, cover, empty, envelope, esc, field, openSheet, picture, plain, plural, select, showDay, splitList, suggestions, toast, watchPictures } from './ui.js';
import { readZip } from './zip.js';

const { TABLE, state, bookById } = data;
const config = window.BOOK_SUPABASE; // written into index.html by scripts/build.js
const THEME = 'book:theme';
const SHOWN_BACKGROUND = 'book:background';
const PICTURE_TURNS = 'book:picture-turns';
const POLL_MS = 8000;
const LOOKUPS_AT_ONCE = 2;
const FAILURES_BEFORE_STOP = 3;
const REDRAW_EVERY = 6; // books
const UNAUTHORIZED = 401;
const KEY_BYTES = 24;
const NOT_RATED = -0.25; // the place on the rating slider before 0
const CELL_GAP = 18; // pixels between entries of a list, the same as --gap in style.css
const PICKED = 'picked-'; // names of the buttons for favorite characters
const FAVORITE = 'favorite-'; // names of the checkboxes for your favorites list, with the id of the book behind it
const TURN_MS = 10000; // how long a book on Home or a quote is shown, at least
const READ_MS = 65; // time to read one letter: a long quote stays longer
const FIRST_BOOK_MS = 1000; // the envelope is open and the first favorite comes out
const BOOK_APART_MS = 160; // time between two books that come out, at most
const ALL_BOOKS_MS = 1500; // time for all of them, so a long list is not slow
const BOOK_OUT_MS = 500; // how long one book needs to leave the envelope
const ENVELOPE_MS = 4500; // after this everything has arrived
const SLIDE_MS = 1600; // how long the change to the next book takes
const SLIDE_FAST_MS = 700; // when you press a button
const FORWARD = ['next', 'last']; // the buttons that go to the right
const CAN_HOVER = matchMedia('(hover: hover)');
const STILL = matchMedia('(prefers-reduced-motion: reduce)');
const SWIPE = 50; // pixels
const PHONE = matchMedia('(max-width: 800px)');

const $main = document.getElementById('main');
const $sheet = document.getElementById('sheet');
let db;

// ---------- menu and pages ----------

const MENU = [['', 'Home'], ['library', 'Library'], ['collections', 'Collections'], ['quotes', 'Quotes'], ['stats', 'Stats']];
const PAGES = {
  '': ({ params }) => pages.home(params),
  library: ({ params }) => pages.library(params),
  collections: ({ params }) => pages.collections(params),
  quotes: ({ params }) => pages.quotes(params),
  stats: ({ params }) => pages.stats(params),
  calendar: ({ params }) => pages.calendar(params),
  series: ({ id }) => pages.series(id),
  book: ({ id }) => pages.book(id),
};
const MENU_OF = { book: 'library', series: 'collections', calendar: 'stats' };

function where() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [page, id] = path.split('/');
  return { page, id, params: new URLSearchParams(query) };
}

let shownPage;
let arrivedAt = 0;
let shownTurn;
let turnedAt = 0;
/** Tells the styles how long ago you came to this page (--arrived) and to this book or quote (--turned), so what grows or blooms there plays once and does not start again when the page is redrawn. `sliding` is how long the new book or quote takes to slide in. */
function markArrival(sliding = 0) {
  const now = performance.now();
  const { page, params } = where();
  const turn = [page, params.get('i'), params.get('view')].join(); // not the whole address: another year on Home keeps the book
  if (turn !== shownTurn) {
    shownTurn = turn;
    turns += 1;
    localStorage.setItem(PICTURE_TURNS, turns);
    showMyPictures();
    turnedAt = now;
    document.documentElement.style.setProperty('--sliding', `${sliding}ms`);
    document.documentElement.toggleAttribute('data-odd-turn'); // the tiny flowers on Home close, and others open
  }
  document.documentElement.style.setProperty('--arrived', `${Math.round(arrivedAt - now)}ms`);
  document.documentElement.style.setProperty('--turned', `${Math.round(turnedAt - now)}ms`);
}

function draw() {
  const place = where();
  if (place.page !== shownPage) {
    shownPage = place.page;
    visits += 1;
    arrivedAt = performance.now();
    document.documentElement.toggleAttribute('data-odd-visit'); // the bars stay on the screen, so only a change starts their animation again
  }
  const current = MENU_OF[place.page] ?? place.page;
  const name = data.journalName();
  document.title = name;
  document.documentElement.dataset.background = data.background();
  localStorage.setItem(SHOWN_BACKGROUND, data.background()); // index.html puts it on before the journal is open
  showMyPictures();
  document.getElementById('header').hidden = false;
  document.getElementById('name').textContent = name;
  document.getElementById('nav').innerHTML = MENU.map(([page, label]) => `<a class="${page === 'stats' ? 'phone' : ''}" href="#/${page}" ${page === current ? 'aria-current="page"' : ''}>${label}</a>`).join('');
  document.getElementById('to-stats').toggleAttribute('aria-current', current === 'stats');
  document.getElementById('offline').hidden = !state.offline;
  $main.innerHTML = (PAGES[place.page] ?? PAGES[''])(place);
  $main.querySelector('.tools [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); // the row slides sideways on a phone
  fillList();
  watchLookups();
  turnByItself();
}

const CHARM_NAMES = ['--charm-1', '--charm-2', '--charm-3', '--charm-4'];
const PICTURE_NAMES = ['--friend', ...CHARM_NAMES, '--corner-1', '--corner-2', '--my-scene'];
let turns = Number(localStorage.getItem(PICTURE_TURNS)) || 0; // goes up with every page, book and quote, and goes on after a refresh
let visits = turns; // goes up with every page
/** The same list, starting `by` places later. */
const startAt = (list, by) => list.map((_, i) => list[(i + by) % list.length]);

/** Gives your own pictures to the styles. theme-charms.css says where they go. They take turns: the one by your book with every page, book and quote, the others with every page. */
function showMyPictures() {
  const all = data.myPictures();
  const { style } = document.documentElement;
  const give = (name, picture) => { if (picture) style.setProperty(name, `url("${picture.url}")`); else style.removeProperty(name); };
  const at = (place, by) => startAt(all.filter((p) => p.place === place), by);
  const friends = at(data.PLACE.FRIEND, visits), charms = at(data.PLACE.CHARM, visits);
  give('--my-picture', all.find((p) => p.place === data.PLACE.FRIEND) ?? all[0]); // for the choice in Settings
  const isOn = data.background() === data.BACKGROUND.MINE;
  const [scene] = isOn ? at(data.PLACE.SCENE, visits) : [];
  document.documentElement.toggleAttribute('data-my-scene', Boolean(scene));
  if (!isOn) return PICTURE_NAMES.forEach((name) => give(name));
  give('--my-scene', scene);
  const [friend] = friends.length ? at(data.PLACE.FRIEND, turns) : charms;
  give('--friend', friend);
  const small = startAt([...charms, ...friends].slice(0, CHARM_NAMES.length), visits); // with few pictures for covers, those by your book help out
  CHARM_NAMES.forEach((name, i) => give(name, small[i % small.length]));
  const others = [...friends, ...charms].filter((p) => p !== friend);
  give('--corner-1', others[0]);
  give('--corner-2', others[1]);
}

/** What slides: the book on Home and the quote on Quotes, each with the function that draws it. */
const SLIDESHOWS = [['.now', pages.nowPanel], ['.page:has(.big-quote)', pages.quotes]];

/** Goes to another book or quote: the old one slides out at one side while the new one comes in from the other. `forward` is the way to the next one, also from the last to the first. */
function slideTo(index, duration, forward) {
  const [box, html] = SLIDESHOWS.find(([selector]) => $main.querySelector(selector));
  const old = $main.querySelector('.slide:not(.leaving)');
  setParam('i', index);
  markArrival(duration);
  $main.querySelector(box).outerHTML = html(where().params);
  if (STILL.matches) return;
  const away = forward ? 1 : -1;
  const move = (el, from, to) => el.animate([{ transform: `translateX(${from * 115}%)` }, { transform: `translateX(${to * 115}%)` }], { duration, easing: 'cubic-bezier(.6, 0, .2, 1)' });
  move($main.querySelector('.slide'), away, 0);
  old.classList.add('leaving');
  old.inert = true;
  $main.querySelector('.stage').append(old);
  move(old, 0, -away).onfinish = () => old.remove();
}

let turnTimer;
/** Goes slowly through the books on Home and through your quotes. It waits while you use the keyboard there, point at the card or at something to press, select text, or have a pop-up open. */
function turnByItself() {
  clearTimeout(turnTimer);
  const stage = $main.querySelector('.stage');
  if (STILL.matches || !(stage?.dataset.count > 1)) return;
  const letters = $main.querySelector('.big-quote p')?.textContent.length ?? 0;
  turnTimer = setTimeout(() => {
    const busy = $main.querySelector(':is(.now, .big-quote) :focus-visible') || !getSelection().isCollapsed
      || (CAN_HOVER.matches && $main.querySelector('.now:hover, .big-quote :is(a, button):hover'));
    if (!busy && canRedraw()) slideTo((Number(stage.dataset.at) + 1) % stage.dataset.count, SLIDE_MS, true);
    turnByItself();
  }, Math.max(TURN_MS, letters * READ_MS));
}

/** Rows and columns that spread a few entries over the whole page: close to square, with few empty places, and never more than fit. */
function evenGrid(count, width, height, mostColumns, mostRows) {
  const uneven = (columns) => {
    const rows = Math.ceil(count / columns);
    return Math.abs(Math.log((width / columns) / (height / rows))) + (columns * rows - count) / count;
  };
  const columns = Array.from({ length: Math.min(count, mostColumns) }, (_, i) => i + 1).filter((n) => Math.ceil(count / n) <= mostRows).sort((a, b) => uneven(a) - uneven(b))[0];
  return [columns, Math.ceil(count / columns)];
}

let envelopeAt = null; // when the envelope with your favorites opened; null while you are on another list
/** Lets the books on the screen come out of an envelope and fly to their cards. Redrawing the page in the meantime goes on where it was. */
function openEnvelope(box, sinceOpened) {
  const screen = box.getBoundingClientRect();
  const places = [...box.querySelectorAll('.card')].map((el) => [el, el.getBoundingClientRect(), el.querySelector('.vol').getBoundingClientRect()]).filter(([, place]) => place.top < screen.bottom);
  const apart = Math.min(BOOK_APART_MS, ALL_BOOKS_MS / places.length);
  box.insertAdjacentHTML('beforeend', envelope);
  box.style.setProperty('--opened', `${Math.round(-sinceOpened)}ms`);
  box.style.setProperty('--empty-at', `${Math.round(FIRST_BOOK_MS + places.length * apart + BOOK_OUT_MS)}ms`);
  places.forEach(([el, place, book], i) => {
    const [x, y] = [book.x + book.width / 2, book.y + book.height / 2];
    el.style.transformOrigin = `${x - place.x}px ${y - place.y}px`;
    el.style.setProperty('--from-x', `${screen.x + screen.width / 2 - x}px`);
    el.style.setProperty('--from-y', `${screen.y + screen.height / 2 - y}px`);
    el.style.setProperty('--turn-of', `${Math.round(FIRST_BOOK_MS + i * apart)}ms`);
    el.classList.add('from-envelope');
  });
}

/** Puts a page's long list on the screen. A computer shows as many entries as fit, with arrows to the rest; a phone shows all of them. */
function fillList() {
  markArrival();
  const box = document.getElementById('results');
  const place = where();
  const list = box && pages.listOf(place);
  if (!list?.fromEnvelope) envelopeAt = null;
  if (!list) return;
  const { look, items, cell, minWidth, rowHeight, spread, none } = list;
  const fits = (space, least) => Math.max(1, Math.floor((space + CELL_GAP) / (least + CELL_GAP)));
  let columns = fits(box.clientWidth, minWidth);
  let rows = fits(box.clientHeight, rowHeight);
  if (spread && !PHONE.matches && items.length && items.length <= columns * rows) [columns, rows] = evenGrid(items.length, box.clientWidth, box.clientHeight, columns, rows);
  const perPage = PHONE.matches ? Math.max(1, items.length) : columns * rows;
  const last = Math.max(0, Math.ceil(items.length / perPage) - 1);
  const page = Math.min(Number(place.params.get('p')) || 0, last);
  box.style.setProperty('--columns', columns);
  box.style.setProperty('--rows', rows);
  box.innerHTML = items.length ? `<div class="cells ${look}">${items.slice(page * perPage, (page + 1) * perPage).map(cell).join('')}</div>` : empty(none);
  if (list.fromEnvelope && items.length && !STILL.matches) {
    envelopeAt ??= performance.now();
    const sinceOpened = performance.now() - envelopeAt;
    if (sinceOpened < ENVELOPE_MS) openEnvelope(box, sinceOpened);
  }
  document.getElementById('pager').innerHTML = `<small>${last ? `${page * perPage + 1} to ${Math.min(items.length, (page + 1) * perPage)} of ${items.length}` : items.length}</small>${last ? arrow('p', page - 1, 'Page before', page > 0) + arrow('p', page + 1, 'Next page', page < last, true) : ''}`;
}

const scrolled = () => [$main.scrollTop, document.getElementById('results')?.scrollTop ?? 0];
function scrollBack([main, results]) {
  $main.scrollTop = main;
  const box = document.getElementById('results');
  if (box) box.scrollTop = results;
}

/** Reloads from the account and redraws, keeping your place on the page. */
async function reload() {
  await data.refresh();
  const place = scrolled();
  draw();
  scrollBack(place);
}

/** Changes one part of the address, such as the shelf or the page of a list. An empty value removes it. */
function setParam(name, value) {
  const { page, id, params } = where();
  if (value === '') params.delete(name); else params.set(name, value);
  if (name !== 'p') params.delete('p'); // another list starts at its first page
  history.replaceState(null, '', `#/${[page, id].filter(Boolean).join('/')}?${params}`);
  shownHash = location.hash;
}

/** Redrawing while you type would take the text away. */
const canRedraw = () => !$sheet.open && !document.hidden && !document.activeElement.matches('input, textarea, select, option');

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
const bookOptions = (none) => [['', none], ...state.books.toSorted((a, b) => a.title.localeCompare(b.title, 'vi')).map((b) => [b.id, b.language ? `${b.title} (${b.language})` : b.title])];
const buttons = (remove = '') => `<footer>${remove}<button class="btn primary">Save</button></footer>`;
const deleteButton = (table, id, what) => (id ? `<button type="button" class="btn danger" data-do="delete" data-table="${table}" data-id="${id}" data-what="${esc(what)}">Delete</button>` : '');
const ratingWords = (value) => (Number(value) === NOT_RATED ? 'not rated' : `${Number(value)} out of ${MAX_RATING}`);
const ratingField = (value) => `<div class="field"><label for="f-rating">Rating: <output id="rating-words">${ratingWords(value ?? NOT_RATED)}</output></label>
  <input type="range" id="f-rating" name="rating" min="${NOT_RATED}" max="${MAX_RATING}" step="0.25" value="${value ?? NOT_RATED}"></div>`;
const ratingOrNull = (v) => (Number(v) === NOT_RATED ? null : Number(v));
const form = (name, id, body) => `<form data-form="${name}" data-id="${id ?? ''}">${body}</form>`;

const NEW_SERIES = 'new'; // the choice in the list of series that asks for a name

const orNull = (v) => v.trim() || null;
const numberOrNull = (v) => (v === '' ? null : Number(v));

function addSheet() {
  openSheet('Add a book', form('add', '', `
    ${field('Title', 'title', { required: true, attrs: 'autocomplete="off"' })}
    ${field('Author', 'authors', { attrs: 'list="authors" autocomplete="off"' })}${suggestions('authors', known('authors'))}
    ${choice('Language', 'language', [...Object.values(LANGUAGE).map((l) => [l, l]), ['', 'Not sure']])}
    ${choice('Format', 'format', [...Object.values(FORMAT).map((f) => [f, f]), ['', 'Not sure']])}
    <label class="check"><input type="checkbox" name="later"> Save it for the future</label>
    <div id="started">${field('Started on', 'day', { type: 'date', value: today(), required: true, attrs: `max="${today()}"` })}</div>
    <footer class="both"><button class="btn primary" name="details" value="yes">Add and look up details</button><button class="btn">Just add</button></footer>
    <small>The lookup finds the cover, author, characters and more. It takes up to two minutes; you can go on in the meantime.</small>`));
}

function finishSheet(book) {
  openSheet('Finished!', form('finish', book.id, `
    <div class="halves"><div><div class="which">${cover(book)}<h3>${esc(book.title)}</h3></div>
    ${field('Finished on', 'day', { type: 'date', value: today(), required: true, attrs: `max="${today()}" ${book.reads[0]?.started_on && !book.reads[0].finished_on ? `min="${book.reads[0].started_on}"` : ''}` })}
    ${ratingField(book.rating)}</div><div>
    ${book.main_characters.length ? `<fieldset class="field"><legend>Favorite characters</legend><div class="row">${book.main_characters.map((name, i) => `<label class="chip"><input type="checkbox" name="${PICKED}${i}" value="${esc(name)}">${esc(name)}</label>`).join('')}</div></fieldset>` : ''}
    ${field(book.main_characters.length ? 'Someone else' : 'Favorite character', 'character', { attrs: 'autocomplete="off"' })}
    ${field('A quote to remember', 'quote', { type: 'textarea', attrs: 'class="low"' })}
    ${field('Who says it', 'character_name', { attrs: 'list="people" autocomplete="off"' })}${suggestions('people', book.main_characters)}</div></div>${buttons()}`));
}

function editSheet(b) {
  const twin = b.work_id && state.books.find((x) => x.work_id === b.work_id && x.id !== b.id);
  openSheet('Edit', form('edit', b.id, `<div class="grid">
    ${field('Title', 'title', { value: b.title, required: true })}
    ${field('Authors (comma between names)', 'authors', { value: b.authors.join(', ') })}
    ${ratingField(b.rating)}
    <div class="pair">${select('Format', 'format', formats, b.format)}${field('Language', 'language', { value: b.language, attrs: 'list="languages"' })}${languageList()}</div>
    <div class="pair">${select('Series', 'series_id', [['', '–'], [NEW_SERIES, 'New series…'], ...state.series.map((s) => [s.id, s.name])], b.series_id, { attrs: 'data-do-change="series"' })}${field('Number in the series', 'series_no', { value: b.series_no, type: 'number', attrs: 'min="0" step="0.5"' })}
      <div id="new-series" hidden>${field('Name of the new series', 'series_name', { required: true, attrs: 'autocomplete="off" disabled' })}</div></div>
    <div class="pair">${field('Pages', 'pages', { value: b.pages, type: 'number', attrs: 'min="1" step="1"' })}${field('First published (year)', 'release_year', { value: b.release_year, type: 'number', attrs: 'step="1"' })}</div>
    ${field('Genres', 'genres', { value: b.genres.join(', ') })}
    ${field('Main characters', 'main_characters', { value: b.main_characters.join(', ') })}
    <div class="pair">${field('Original title', 'original_title', { value: b.original_title })}${field('Original language', 'original_language', { value: b.original_language })}</div>
    ${select('Same story as', 'twin', bookOptions('–').filter(([id]) => id !== b.id), twin?.id)}
    ${field('About', 'description', { value: b.description, type: 'textarea' })}
    ${field('My notes', 'notes', { value: b.notes, type: 'textarea' })}</div>
    <label class="check"><input type="checkbox" name="favorite" ${b.favorite ? 'checked' : ''}> ${esc(data.favoritesTitle())}</label>
    ${buttons(`<label class="check"><input type="checkbox" name="read_before" ${b.read_before ? 'checked' : ''}> I had read this before the dates in this journal</label>${deleteButton(TABLE.BOOKS, b.id, `"${b.title}" with its dates`)}`)}`));
}

function readSheet(book, read) {
  openSheet('Dates', form('read', book.id, `<input type="hidden" name="read" value="${read?.id ?? ''}">
    ${field('Started', 'started', { type: 'date', value: read?.started_on, attrs: `max="${today()}"` })}
    ${field('Finished', 'finished', { type: 'date', value: read?.finished_on, attrs: `max="${today()}"`, hint: 'Clear it if you are still reading.' })}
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

/** All books with a checkbox each. The ones already marked come first. */
function favoritesSheet() {
  const books = state.books.toSorted((a, b) => b.favorite - a.favorite || pages.newestFirst(a, b));
  const choose = (b) => `<label class="check" data-words="${esc(plain(`${b.title} ${b.authors.join(' ')}`))}"><input type="checkbox" name="${FAVORITE}${b.id}" ${b.favorite ? 'checked' : ''}>${cover(b)}<span>${esc(b.title)}<small>${esc(b.authors.join(', '))}</small></span></label>`;
  openSheet(data.favoritesTitle(), `<input type="search" id="find-book" placeholder="Title or author" aria-label="Find a book">
    ${form('favorites', '', `<div class="choose">${books.map(choose).join('')}</div>${buttons()}`)}`);
}

function seriesSheet(s) {
  openSheet(s ? 'Edit the series' : 'Add a series', form('series', s?.id, `
    ${field('Name', 'name', { value: s?.name, required: true })}
    ${field('How many books it has', 'total', { value: s?.total, type: 'number', attrs: 'min="1" step="1"' })}
    ${buttons(deleteButton(TABLE.SERIES, s?.id, 'this series. The books stay'))}`));
}

function characterSheet(c) {
  openSheet(c ? c.name : 'Add a character', form('character', c?.id, `
    ${c?.image_url ? `<span class="portrait">${picture(c.image_url)}</span>` : ''}
    ${field('Name', 'name', { value: c?.name, required: true })}
    ${select('Book', 'book_id', bookOptions('–'), c?.book_id)}
    ${field('Picture', 'picture', { type: 'file', attrs: 'accept="image/*"' })}
    ${field('Why I like them', 'notes', { value: c?.notes, type: 'textarea' })}
    ${buttons(deleteButton(TABLE.CHARACTERS, c?.id, 'this character'))}`));
}

function coverSheet(b) {
  openSheet('Cover', `
    ${b.cover_options.length ? `<h3>Found by the lookup</h3><div class="options">${b.cover_options.map((url) => `<button data-do="use-cover" data-id="${b.id}" data-url="${esc(url)}" aria-label="Use this cover">${picture(url)}</button>`).join('')}</div>` : ''}
    <label class="btn">Upload a picture<input type="file" accept="image/*" hidden data-do-change="cover-file" data-id="${b.id}"></label>
    ${form('cover', b.id, `${field('Link to a picture', 'url', { type: 'url', required: true, attrs: 'placeholder="https://…"' })}${buttons(b.cover_url ? `<button type="button" class="btn danger" data-do="remove-cover" data-id="${b.id}">Remove the cover</button>` : '')}`)}`);
}

const goalSheet = (year) => openSheet(`Goal for ${year}`, form('goal', year, `${field('Books to finish', 'target', { type: 'number', value: state.goals.find((g) => g.year === Number(year))?.target, attrs: 'min="1" step="1"', hint: 'Leave it empty for no goal.' })}${buttons()}`));

/** The series with this name. It is added when the journal does not have it yet. */
async function seriesNamed(name) {
  if (!name) throw new Error('Give the new series a name.');
  const known = state.series.find((s) => sameText(s.name, name));
  if (known) return known.id;
  const { id } = await data.saveRow(TABLE.SERIES, null, { name });
  await data.refresh(); // when saving the book fails, trying again finds this series
  return id;
}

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
  async pictures(f) {
    const kept = cut.flatMap((p, i) => (f[`keep-${i}`] ? [{ blob: p.blob, place: f[`place-${i}`] }] : []));
    if (!kept.length) throw new Error('Tick at least one picture.');
    await data.addPictures(kept);
    toast(`Added ${plural(kept.length, 'picture')}`);
  },
  async add(f) {
    const status = f.later ? STATUS.TBR : STATUS.READING;
    const added = await data.addBook({ title: f.title, authors: splitList(f.authors), status, day: f.day ?? today(), language: orNull(f.language), format: orNull(f.format) });
    if (f.details && (added.result === ADD_RESULT.ADDED || bookById(added.id)?.lookup_status !== LOOKUP.DONE)) startLookup(added.id);
    toast({ [ADD_RESULT.ADDED]: `Added to ${STATUS_LABEL[status]}`, [ADD_RESULT.MOVED]: `Already in your journal. Moved to ${STATUS_LABEL[status]}`, [ADD_RESULT.UNCHANGED]: 'Already in your journal' }[added.result]);
    location.hash = added.result === ADD_RESULT.ADDED && !f.later ? '#/' : `#/book/${added.id}`;
  },
  async finish(f, id) {
    await data.setStatus(id, STATUS.FINISHED, f.day);
    await data.saveRow(TABLE.BOOKS, id, { rating: ratingOrNull(f.rating) });
    await data.refresh(); // when you save again after an error, some characters may be there already
    const already = state.characters.filter((c) => c.book_id === id).map((c) => c.name);
    const picked = [...Object.keys(f).filter((k) => k.startsWith(PICKED)).map((k) => f[k]), ...splitList(f.character)];
    for (const name of picked) {
      if (already.some((other) => sameText(other, name))) continue;
      await data.saveRow(TABLE.CHARACTERS, null, { name, book_id: id });
      already.push(name);
    }
    if (f.quote.trim()) await data.saveRow(TABLE.QUOTES, null, { quote: f.quote.trim(), book_id: id, character_name: orNull(f.character_name) });
    toast('Finished! It is on the shelf now.');
  },
  async edit(f, id) {
    const seriesId = f.series_id === NEW_SERIES ? await seriesNamed(f.series_name.trim()) : orNull(f.series_id);
    await data.saveRow(TABLE.BOOKS, id, {
      title: f.title.trim(), authors: splitList(f.authors), rating: ratingOrNull(f.rating), format: orNull(f.format), genres: splitList(f.genres), main_characters: splitList(f.main_characters),
      language: orNull(f.language), pages: numberOrNull(f.pages), series_id: seriesId, series_no: numberOrNull(f.series_no), original_title: orNull(f.original_title), original_language: orNull(f.original_language),
      release_year: numberOrNull(f.release_year), work_id: await storyOf(bookById(id), f.twin), read_before: f.read_before === 'on', favorite: f.favorite === 'on', description: orNull(f.description), notes: f.notes.trim(),
    });
  },
  async read(f, id) {
    const { reads } = bookById(id);
    const before = reads.find((r) => r.id === f.read);
    if (!f.started && !f.finished) throw new Error(before?.finished_on ? 'Fill in the day you started. A book you are still reading needs it.' : 'Fill in at least one date.');
    if (f.started && f.finished && f.finished < f.started) throw new Error('The finish date is before the start date.');
    const open = !f.finished && reads.find((r) => !r.finished_on && r.id !== f.read);
    if (open) {
      if (!before) throw new Error('You are already reading this book. Finish that read first.');
      // Only one read can be open, so the other one has to go.
      if (!await ask(`This book has other open dates too, since ${showDay(open.started_on)}. Delete those and go on with these?`, 'Delete those')) return true;
      await data.removeRow(TABLE.READS, open.id);
    }
    await data.saveRead(id, orNull(f.read), orNull(f.started), orNull(f.finished));
  },
  quote: (f, id) => data.saveRow(TABLE.QUOTES, id, { quote: f.quote.trim(), book_id: orNull(f.book_id), character_name: orNull(f.character_name), chapter: orNull(f.chapter), page: orNull(f.page) }),
  async favorites(f) {
    const changed = state.books.filter((b) => b.favorite !== (`${FAVORITE}${b.id}` in f));
    const ids = (marked) => changed.filter((b) => b.favorite === marked).map((b) => b.id);
    if (changed.length) await data.setFavorites(ids(false), ids(true));
  },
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
  names: (f) => data.saveNames(f.name.trim(), f.favorites.trim()),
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
  toast(failed ? `${done - failed} looked up, ${failed} failed. ${reason}` : `${plural(done, 'book')} looked up`, failed > 0);
  if (document.getElementById('bulk')) fillSheet();
}

// ---------- settings ----------

const THEMES = [['light', 'Pink'], ['dark', 'Evening'], ['', 'Same as the device']];
const BACKGROUNDS = [[data.BACKGROUND.LIGHT, 'Window light'], [data.BACKGROUND.ROSES, 'Roses'], [data.BACKGROUND.FLOWERS, 'Pressed flowers'], [data.BACKGROUND.WATER, 'Water drop'], [data.BACKGROUND.WATERCOLOR, 'Watercolor'], [data.BACKGROUND.SILK, 'Silk'], [data.BACKGROUND.BOOK, 'Open book'], [data.BACKGROUND.EGG, 'Sleepy egg'], [data.BACKGROUND.MINE, 'My pictures'], [data.SURPRISE, 'Surprise me']];
const backgroundChoice = () => `<fieldset class="field"><legend>Background</legend><div class="scenes">${BACKGROUNDS.map(([id, label]) => `<label><input type="radio" name="background" value="${id}" ${id === data.chosenBackground() ? 'checked' : ''} data-do-change="background"><span class="scene scene-${id}"></span>${label}</label>`).join('')}</div><small>Behind the book on Home and the quote on Quotes. Each one also brings its own small friend and decorations to the whole app. Surprise me changes every day.</small></fieldset>`;
const row = (action, label, note = '') => `<li><button data-do="${action}">${label}<small>${note}</small></button></li>`;

function settingsSheet() {
  const left = data.missingDetails().length;
  openSheet('Settings', `${form('names', '', `${field('Name of your journal', 'name', { value: data.journalName(), required: true, attrs: `maxlength="${data.MAX_NAME}"` })}
    ${field('Title of your favorites list', 'favorites', { value: data.favoritesTitle(), attrs: `maxlength="${data.MAX_NAME}"`, hint: `The books with hearts, in Collections. Leave it empty for "${data.DEFAULT_FAVORITES_TITLE}".` })}${buttons()}`)}
    ${choice('Colors', 'theme', THEMES, localStorage.getItem(THEME) ?? '', 'data-do-change="theme"')}
    ${backgroundChoice()}
    <ul class="list">${row('pictures-sheet', 'My pictures', data.myPictures().length || 'Add your own')}${row('fill-sheet', 'Fill in missing details', bulk ? 'Working…' : left || '')}${row('import-sheet', 'Import from Notion')}${row('keys-sheet', 'iPhone Shortcuts')}${row('backup', 'Download a backup', 'Everything except pictures')}${row('sign-out', 'Sign out', esc(db.user.email))}</ul>`);
}

const PLACES = [[data.PLACE.FRIEND, 'By your book'], [data.PLACE.CHARM, 'On covers'], [data.PLACE.SCENE, 'Behind the book']];
let cut = []; // the pictures from the last files, before you save them

function picturesSheet() {
  const saved = data.myPictures();
  openSheet('My pictures', `<p>Choose pictures from this device. A plain background is cut away, and a sheet with several figures becomes single pictures. You see the result before anything is saved.</p>
    <label class="btn primary">Add pictures<input type="file" accept="image/*" multiple hidden data-do-change="pictures"></label>
    <div class="pieces">${saved.map((p) => `<div class="piece">${picture(p.url)}${select('Place', `place-${p.file}`, PLACES, p.place, { attrs: `data-do-change="picture-place" data-file="${esc(p.file)}"` })}<button class="link" data-do="remove-picture" data-file="${esc(p.file)}">Delete</button></div>`).join('')}</div>
    ${saved.length ? `<p><small>${saved.length} of ${data.MAX_PICTURES}. Anyone who has the exact link to a picture can open it.</small></p>` : ''}`);
}

/** Shows what was cut out of the files, to choose from. */
function cutSheet() {
  openSheet('Choose what to keep', form('pictures', '', `<div class="pieces">${cut.map((p, i) => `<div class="piece"><label><input type="checkbox" name="keep-${i}" ${p.chosen ? 'checked' : ''} aria-label="Keep this picture">${picture(p.url)}</label>${select('Place', `place-${i}`, PLACES, p.place)}</div>`).join('')}</div>${buttons()}`));
}

function fillSheet() {
  const left = data.missingDetails().length;
  const bare = data.missingCovers().length;
  const idle = `<p>${left ? `${plural(left, 'book')} ${left === 1 ? 'has' : 'have'} not been looked up yet. The lookup finds covers, authors, characters and more. It never changes what you typed.` : 'Every book has been looked up.'}</p>
    ${left ? `<p>Keep the page open while it works. You can stop and go on later.</p><button class="btn primary" data-do="bulk">Fill in all ${left}</button>` : ''}
    ${bare ? `<p>${plural(bare, 'book')} ${bare === 1 ? 'was' : 'were'} looked up but ${bare === 1 ? 'has' : 'have'} no cover.</p><button class="btn" data-do="bulk-covers">Search again for ${bare === 1 ? 'it' : 'them'}</button>` : ''}`;
  openSheet('Fill in missing details', `<div id="bulk">${bulk?.html ?? idle}</div>`);
}

const importSheet = () => openSheet('Import from Notion', `<p>In Notion, open Reading Journal → ••• → Export → Markdown & CSV, with subpages. Then choose the zip file. You see what will be added before anything is saved, and importing again only adds what is new.</p>
  <label class="btn primary">Choose the zip file<input type="file" accept=".zip,application/zip" hidden data-do-change="import"></label><div id="import"></div>`);

function keysSheet() {
  openSheet('iPhone Shortcuts', '<p>A key lets a Shortcut add books for you.</p><div id="keys"></div><button class="btn primary" data-do="new-key">New key</button>');
  drawKeys();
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
  document.getElementById('import').innerHTML = `<p>Imported ${plural(rows.books.length, 'book')}.</p>${problems.map((p) => `<p>${esc(p)}</p>`).join('')}`;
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
    <li>Request Body: <b>JSON</b>. Add the text fields <b>title</b> = Provided Input and <b>status</b> = reading (or: to read).</li><li>Add <b>Get Dictionary Value</b> for <b>message</b>, then <b>Show Notification</b>.</li></ol>
    <h3>Finish a book</h3><ol><li>Add <b>Get Contents of URL</b> as above, with one JSON text field: <b>list</b> = reading.</li><li>Add <b>Get Dictionary Value</b> for <b>books</b>, then <b>Choose from List</b>.</li>
    <li>Add <b>Get Contents of URL</b> again, with <b>title</b> = Chosen Item and <b>status</b> = finished.</li><li>Add <b>Get Dictionary Value</b> for <b>message</b>, then <b>Show Notification</b>.</li></ol>
    <p>You can also send author, language, format, rating and date (2026-12-18).</p>`);
}

// ---------- buttons ----------

const theBook = (el) => bookById(el.dataset.id);
const saving = async (work) => { await work(); await reload(); };

/** What buttons do, by their data-do name. */
const ACTIONS = {
  close: closeSheet,
  back: () => (cameFrom ? history.back() : location.replace('#/library')),
  set(el) {
    const { name, value, way } = el.dataset;
    if (el.closest('.now, .big-quote')) {
      slideTo(Number(value), SLIDE_FAST_MS, FORWARD.includes(way));
      turnByItself();
    } else {
      setParam(name, value);
      draw();
    }
    const same = `[data-name="${name}"]`;
    (way ? $main.querySelector(`${same}[data-way="${way}"]`) : $main.querySelector(`${same}[aria-pressed="true"]`) ?? $main.querySelector(same))?.focus(); // so the keyboard stays where it was
  },
  /** Shows the book and your notes for one character, and puts the others back. */
  'turn-character'(el) {
    const person = el.closest('.person');
    for (const x of $main.querySelectorAll('.person')) {
      const turned = x === person && !x.classList.contains('turned');
      x.classList.toggle('turned', turned);
      x.querySelector('h3 button').setAttribute('aria-expanded', turned);
    }
  },
  settings: settingsSheet,
  'fill-sheet': fillSheet,
  'import-sheet': importSheet,
  'keys-sheet': keysSheet,
  add: addSheet,
  finish: (el) => finishSheet(theBook(el)),
  edit: (el) => editSheet(theBook(el)),
  cover: (el) => coverSheet(theBook(el)),
  goal: (el) => goalSheet(el.dataset.id),
  'edit-read': (el) => readSheet(theBook(el), theBook(el).reads.find((r) => r.id === el.dataset.read)),
  'edit-quote': (el) => quoteSheet(state.quotes.find((q) => q.id === el.dataset.id), el.dataset.book),
  async 'home-quote'(el) {
    const { id } = el.dataset;
    const chosen = data.chosenQuote()?.id !== id;
    await data.chooseQuote(chosen ? id : null);
    for (const b of $main.querySelectorAll('[data-do="home-quote"]')) b.setAttribute('aria-pressed', chosen && b.dataset.id === id);
    toast(chosen ? 'This quote is on Home today' : 'Home chooses the quote again');
  },
  'favorites-sheet': favoritesSheet,
  'edit-series': (el) => seriesSheet(state.series.find((s) => s.id === el.dataset.id)),
  'edit-character': (el) => characterSheet(state.characters.find((c) => c.id === el.dataset.id)),
  start: (el) => saving(() => data.setStatus(el.dataset.id, STATUS.READING)),
  shuffle() {
    const list = state.books.filter((b) => b.status === STATUS.TBR);
    const b = list[Math.floor(Math.random() * list.length)];
    openSheet('How about…', `<div class="center">${cover(b)}<h3>${esc(b.title)}</h3><p>${esc(b.authors.join(', '))}</p>
      <div class="row"><button class="btn primary" data-do="start-pick" data-id="${b.id}">Start reading</button><button class="btn" data-do="shuffle">Another</button></div></div>`);
  },
  async 'start-pick'(el) { await saving(() => data.setStatus(el.dataset.id, STATUS.READING)); closeSheet(); },
  'look-up'(el) { startLookup(el.dataset.id); draw(); },
  async 'use-cover'(el) { await saving(() => changeCover(el.dataset.id, () => data.coverFromLink(el.dataset.id, el.dataset.url))); closeSheet(); },
  async 'remove-cover'(el) { await saving(() => changeCover(el.dataset.id, () => data.saveRow(TABLE.BOOKS, el.dataset.id, { cover_url: null }))); closeSheet(); },
  async 'remove-photo'(el) {
    if (!await ask('Delete this photo?', 'Delete')) return;
    await saving(() => data.saveRow(TABLE.BOOKS, el.dataset.id, { photos: theBook(el).photos.filter((p) => p !== el.dataset.url) }));
    await data.removeImages([el.dataset.url]);
  },
  async delete(el) {
    const { table, id, what } = el.dataset;
    if (!await ask(`Delete ${what}?`, 'Delete')) return;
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
  'pictures-sheet': picturesSheet,
  async 'remove-picture'(el) {
    if (!await ask('Delete this picture?', 'Delete')) return;
    await data.removePicture(data.myPictures().find((p) => p.file === el.dataset.file));
    picturesSheet();
    draw();
  },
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
  series(el) {
    const isNew = el.value === NEW_SERIES;
    const name = document.getElementById('f-series_name');
    document.getElementById('new-series').hidden = !isNew;
    name.disabled = !isNew; // a field that is switched off is not asked for and not saved
    if (isNew) name.focus();
  },
  async shelf(el) {
    if (el.value === STATUS.READING) {
      return saving(async () => {
        if (await data.backToReading(theBook(el))) toast(`Moved to ${STATUS_LABEL[STATUS.READING]}. The finish day is removed.`);
      });
    }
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
  async pictures(el) {
    const files = [...el.files];
    el.closest('label').firstChild.textContent = 'Cutting…';
    const read = [];
    try { for (const file of files) read.push(...await readPicture(file)); } catch (err) { picturesSheet(); throw err; }
    for (const p of cut) URL.revokeObjectURL(p.url);
    cut = read.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }));
    cutSheet();
  },
  async 'picture-place'(el) {
    try { await data.placePicture(el.dataset.file, el.value); } finally { picturesSheet(); }
    draw();
  },
  async background(el) {
    if (el.value === data.BACKGROUND.MINE && !data.myPictures().length) return picturesSheet(); // it needs pictures first
    try {
      await data.chooseBackground(el.value);
    } catch (err) {
      settingsSheet(); // shows the one that is still saved
      throw err;
    }
    draw();
  },
};

function filterLibrary(el) {
  setParam(el.dataset.filter, el.value);
  fillList();
}

const places = new Map(); // how far each page was scrolled, to come back to the same spot
let shownHash = location.hash;
let shownPlace = [0, 0];
let cameFrom = false; // whether there is an earlier page in this app to go back to

async function press(el) {
  el.disabled = true; // no second tap while it is working
  await run(() => ACTIONS[el.dataset.do](el));
  el.disabled = false;
}

function listen() {
  watchPictures();
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (el) press(el);
    else if (e.target === $sheet) closeSheet(); // a tap next to the sheet
  });
  // The left and right keys, and a swipe on a phone, do the same as the < and > buttons.
  const turn = (box, way) => box.querySelector(`[data-way="${way}"]:enabled`)?.click();
  document.addEventListener('keydown', (e) => {
    const way = { ArrowLeft: 'back', ArrowRight: 'next' }[e.key];
    if (way && !$sheet.open && !e.target.matches('input, textarea, select, option')) turn($main, way);
  });
  let touch = null;
  document.addEventListener('touchstart', (e) => { touch = { box: e.target.closest('[data-swipe]'), x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const x = e.changedTouches[0].clientX - touch.x, y = e.changedTouches[0].clientY - touch.y;
    if (!touch.box || Math.abs(x) < SWIPE || Math.abs(x) < Math.abs(y)) return;
    const pager = touch.box.querySelector('[data-way]') ? touch.box : $main;
    turn(pager, x < 0 ? 'next' : 'back');
  });
  document.addEventListener('input', (e) => {
    if (e.target.dataset.filter) filterLibrary(e.target);
    if (e.target.id === 'find-book') for (const row of $sheet.querySelectorAll('[data-words]')) row.hidden = !row.dataset.words.includes(plain(e.target.value));
    if (e.target.id === 'f-rating') document.getElementById('rating-words').textContent = ratingWords(e.target.value);
    if (e.target.name === 'later') {
      document.getElementById('started').hidden = e.target.checked;
      document.getElementById('f-day').disabled = e.target.checked; // a hidden field must not stop the form
    }
  });
  addEventListener('resize', fillList);
  document.addEventListener('change', (e) => {
    const name = e.target.dataset.doChange;
    if (name && (e.target.type !== 'file' || e.target.files.length)) run(() => CHANGES[name](e.target));
  });
  document.addEventListener('submit', async (e) => {
    const { form: name, id } = e.target.dataset;
    if (!name) return;
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.target, e.submitter)); // with the button that was pressed
    const all = [...e.target.querySelectorAll('footer button')];
    for (const b of all) b.disabled = true;
    await run(async () => {
      const keepOpen = await FORMS[name](values, id);
      if (keepOpen !== true) closeSheet();
      await reload();
    });
    for (const b of all) b.disabled = false;
  });
  addEventListener('hashchange', () => {
    places.set(shownHash, shownPlace);
    shownHash = location.hash;
    cameFrom = true;
    draw();
    scrollBack(places.get(shownHash) ?? [0, 0]);
  });
  document.addEventListener('scroll', () => { shownPlace = scrolled(); }, { passive: true, capture: true });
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
