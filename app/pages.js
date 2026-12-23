// The pages. Each one returns its HTML from the journal in memory; app.js handles the taps.
// Long lists are described by `listOf`, and app.js shows as many entries as fit on the screen.
import { bars, bookPiles, columns, languageColumns } from './charts.js';
import { BACKGROUND, background, bookById, chosenQuote, favoritesTitle, isLookingUp, reading, state } from './data.js';
import { FORMAT, LANGUAGE, LOOKUP, MAX_RATING, STATUS, STATUS_LABEL } from './rules.js';
import { MONTHS_IN_YEAR, average, calendarMonth, daysBetween, finishedReads, goalPace, lastFinished, median, monthOf, pickOfTheDay, readsInYear, sameStories, tally, timesRead, today, yearOf, yearsOf } from './stats.js';
import { SHELVES, arrow, bookLink, card, chips, cornerHearts, cover, empty, esc, heart, jump, link, monthName, picture, plain, plural, shadeOf, showDay, volume } from './ui.js';

const TOP_RATING = 9; // a book with this rating or more is top rated
const TOP = 5;
const STATS_VIEW = { TIME: 'time', BEST: 'best-books', TASTE: 'taste' }; // also the style of each view in style.css
const ON_THE_SHELF = 24; // more than fits on one line; the rest is cut off
const YEARS_ON_CHART = 8;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHELF_HEIGHTS = [92, 100, 88, 97, 91, 99, 94]; // percent, so the books don't all have the same height
const LONG_QUOTE = 260; // letters
const MEDIUM_QUOTE = 150;
const ALL_YEARS = 'all';
const SORT = { NEWEST: 'newest', RATING: 'rating', TITLE: 'title', AUTHOR: 'author' };
const SHELF = { ...STATUS, TOP_RATED: 'top-rated' };
export const KIND = { SERIES: 'series', CHARACTERS: 'characters', LANGUAGES: 'languages', REPEATS: 'repeats', FAVORITES: 'favorites', AUTHORS: 'authors' };
const kindLabels = () => ({ [KIND.SERIES]: 'Series', [KIND.CHARACTERS]: 'Favorite characters', [KIND.LANGUAGES]: 'Multi-language reads', [KIND.REPEATS]: 'Repeat reads', [KIND.FAVORITES]: favoritesTitle(), [KIND.AUTHORS]: 'Authors' });
const QUOTE_VIEW = { ONE: 'one', SEVERAL: 'several' };

const allMonths = Array.from({ length: MONTHS_IN_YEAR }, (_, i) => i + 1);
const meanRating = (books) => average(books.filter((b) => b.rating !== null).map((b) => b.rating));
const back = '<button class="link" data-do="back">Back</button>';
/** A round button that changes one part of the address, such as the shelf. */
const chip = (name, value, label, on) => `<button class="chip" data-do="set" data-name="${name}" data-value="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
/** Longer quotes get smaller letters. */
const quoteSize = (q) => {
  if (q.quote.length > LONG_QUOTE) return 'long';
  return q.quote.length > MEDIUM_QUOTE ? 'medium' : 'short';
};
const listPage = (top, tools = '') => `<div class="page"><div class="top">${top}<span id="pager"></span></div>${tools}<div id="results"></div></div>`;

// ---------- roses ----------

const withRoses = () => background() === BACKGROUND.ROSES;
/** The long vine on Home and Quotes. Each part is its own picture, so they can appear one after another. */
const vine = () => (withRoses() ? `<div class="vine"><div>${['stem', 'thin', 'leaves', 'sister', 'rose'].map((part) => `<i class="vine-${part}"></i>`).join('')}</div></div>` : '');

// ---------- home ----------

export function nowPanel(params) {
  const books = reading();
  if (!books.length) {
    const pick = state.books.some((b) => b.status === STATUS.TBR);
    return `<div class="now none"><div class="txt"><h2>Nothing open right now</h2>${pick ? '<button class="btn" data-do="shuffle">Pick my next book</button>' : '<button class="btn" data-do="add">Add a book</button>'}</div></div>`;
  }
  const i = Math.min(Number(params.get('i')) || 0, books.length - 1);
  const b = books[i];
  const open = b.reads.find((r) => !r.finished_on);
  const words = [b.authors.join(', '), open && `Day ${daysBetween(open.started_on, today())}`].filter(Boolean).join(' · ');
  const last = books.length - 1;
  return `<div class="now" data-swipe>${vine()}<div class="stage" data-at="${i}" data-count="${books.length}"><div class="slide">${bookLink(b, volume(b))}
    <div class="txt"><small>Reading now</small><h2>${bookLink(b, esc(b.title))}</h2><small>${isLookingUp(b) ? 'Looking up the details…' : esc(words)}</small>
      <button class="btn" data-do="finish" data-id="${b.id}">Mark as finished</button></div></div></div>
    <div class="foot"><a class="under" href="${link('library', { shelf: STATUS.READING })}">Show all</a>
      ${last ? `<span class="turn">${jump('i', 0, 'Newest book', i > 0)}${arrow('i', i - 1, 'Newer book', i > 0)}<small>${i + 1} of ${books.length}</small>${arrow('i', i + 1, 'Older book', i < last, true)}${jump('i', last, 'Oldest book', i < last, true)}</span>` : ''}</div></div>`;
}

/** How many books you finished in English and in Vietnamese, with a line that shows the shares. */
function languageCounts(reads) {
  const count = (language) => reads.filter(({ book }) => book.language === language).length;
  const english = count(LANGUAGE.ENGLISH), vietnamese = count(LANGUAGE.VIETNAMESE);
  const other = reads.length - english - vietnamese;
  return `<span class="languages"><span class="lang"><span><b class="n">${english}</b><i>in </i>English</span>${other ? `<span><b class="n">${other}</b>other</span>` : ''}<span><b class="n">${vietnamese}</b><i>in </i>Vietnamese</span></span>
    <span class="split"><i class="c2" style="flex-grow:${english}"></i><i class="c3" style="flex-grow:${other}"></i><i class="c1" style="flex-grow:${vietnamese}"></i></span></span>`;
}

function yearPanel(params, finished) {
  const thisYear = yearOf(today());
  const year = Number(params.get('y')) || thisYear;
  const reads = readsInYear(finished, year);
  const months = allMonths.map((m) => reads.filter(({ read }) => monthOf(read.finished_on) === m).length);
  const top = Math.max(1, ...months);
  const mean = meanRating([...new Set(reads.map((r) => r.book))]);
  const goal = state.goals.find((g) => g.year === year);
  const opt = (value, label) => `<span class="opt"><b class="n">${value}</b><small>${label}</small></span>`;
  return `<section class="numbers-row"><div class="yr">${arrow('y', year - 1, 'Year before', year > (yearsOf(finished).at(-1) ?? thisYear))}<div><b class="n">${reads.length}</b><small>${goal ? `of ${goal.target} ` : ''}finished in ${year}</small></div>${arrow('y', year + 1, 'Year after', year < thisYear, true)}</div>
    <a class="all" href="${link('stats', { year })}" aria-label="More stats for ${year}">
      ${languageCounts(reads)}
      <span class="months"><span class="mini">${months.map((n, m) => `<i style="height:${(n / top) * 100}%" data-tip="${monthName(m + 1)}: ${n}"></i>`).join('')}</span><span class="letters">${allMonths.map((m) => `<small>${monthName(m, 'narrow')}</small>`).join('')}</span></span>
      ${opt(mean === null ? '–' : mean.toFixed(1), 'average rating')}${opt(reads.filter(({ book }) => book.format === FORMAT.AUDIOBOOK).length, 'audiobooks')}${opt(state.books.filter((b) => b.status === STATUS.TBR).length, 'to be read')}
      <span class="opt more">More stats</span></a></section>`;
}

export function home(params) {
  if (!state.books.length) {
    return `<div class="page">${empty('Your journal is empty.')}<p class="center"><button class="btn primary" data-do="import-sheet">Import from Notion</button> <button class="btn" data-do="add">Add a book</button></p></div>`;
  }
  const finished = finishedReads(state.books);
  const short = state.quotes.filter((q) => q.quote.length <= LONG_QUOTE); // a long one does not fit next to your book
  const quote = chosenQuote() ?? pickOfTheDay(short.length ? short : state.quotes, today());
  const latest = [...new Set(finished.map((r) => r.book))].slice(0, ON_THE_SHELF);
  return `<div class="home"><section class="hero ${quote ? '' : 'alone'}">${quote ? `<a class="say" href="${link('quotes', { i: state.quotes.indexOf(quote) })}"><p class="${quoteSize(quote)}">${esc(quote.quote)}</p><small>${esc([quote.character_name, quote.book?.title].filter(Boolean).join(', '))}</small></a>` : ''}${nowPanel(params)}</section>
    <section><div class="shelf" aria-label="Latest finished books">${latest.map((b, i) => `<a href="#/book/${b.id}" title="${esc(b.title)}" aria-label="${esc(b.title)}" style="--size:${SHELF_HEIGHTS[i % SHELF_HEIGHTS.length]}">${volume(b)}</a>`).join('')}</div></section>
    ${yearPanel(params, finished)}</div>`;
}

// ---------- library ----------

export const newestFirst = (a, b) => lastFinished(b).localeCompare(lastFinished(a)) || (b.reads[0]?.started_on ?? '').localeCompare(a.reads[0]?.started_on ?? '') || b.created_at.localeCompare(a.created_at);
const SORTERS = {
  [SORT.NEWEST]: newestFirst,
  [SORT.RATING]: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || newestFirst(a, b),
  [SORT.TITLE]: (a, b) => a.title.localeCompare(b.title, 'vi'),
  [SORT.AUTHOR]: (a, b) => (a.authors[0] ?? '\uffff').localeCompare(b.authors[0] ?? '\uffff', 'vi'),
};
const onShelf = (b, shelf) => (shelf === SHELF.TOP_RATED ? b.rating >= TOP_RATING : b.status === shelf);
const matches = (b, q) => plain([b.title, b.original_title, ...b.authors, ...b.main_characters, ...b.genres, b.series?.name].join(' ')).includes(plain(q));
/** What each filter in the address checks. */
const FILTERS = {
  shelf: onShelf,
  q: matches,
  author: (b, v) => b.authors.includes(v),
  language: (b, v) => b.language === v,
  format: (b, v) => b.format === v,
  genre: (b, v) => b.genres.includes(v),
  year: (b, v) => b.reads.some((r) => r.finished_on && yearOf(r.finished_on) === Number(v)),
};
const SORT_LABEL = { [SORT.NEWEST]: 'Newest first', [SORT.RATING]: 'Best rated', [SORT.TITLE]: 'By title', [SORT.AUTHOR]: 'By author' };
/** The order when you did not choose one: Top rated starts with the best rated. */
const usualSort = (params) => (params.get('shelf') === SHELF.TOP_RATED ? SORT.RATING : SORT.NEWEST);
const libraryBooks = (params) => state.books
  .filter((b) => Object.entries(FILTERS).every(([name, test]) => !params.get(name) || test(b, params.get(name))))
  .sort(SORTERS[params.get('sort')] ?? SORTERS[usualSort(params)]);

export function library(params) {
  const shelf = params.get('shelf') ?? '';
  const author = params.get('author');
  const shelves = [['', 'All'], ...SHELVES, [SHELF.TOP_RATED, 'Top rated']].filter(([id]) => id !== SHELF.STOPPED || state.books.some((b) => b.status === STATUS.STOPPED));
  const filter = (name, label, values) => `<select data-filter="${name}" aria-label="${label}"><option value="">${label}</option>${values.map(([v, text]) => `<option value="${esc(v)}" ${params.get(name) === String(v) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
  const names = (key) => tally(state.books.flatMap((b) => b[key] ?? [])).map(([v]) => [v, v]);
  return listPage(`<h1>Library</h1><input type="search" data-filter="q" placeholder="Title, author or character" aria-label="Search" value="${esc(params.get('q') ?? '')}">`,
    `<div class="tools">${author ? `<button class="chip" data-do="set" data-name="author" data-value="" aria-pressed="true" aria-label="Show all authors">${esc(author)} ✕</button>` : ''}${shelves.map(([id, label]) => chip('shelf', id, label, id === shelf)).join('')}
      ${filter('language', 'Language', names('language'))}${filter('year', 'Year', yearsOf(finishedReads(state.books)).map((y) => [y, y]))}${filter('format', 'Format', Object.values(FORMAT).map((f) => [f, f]))}${filter('genre', 'Genre', names('genres'))}
      ${filter('sort', SORT_LABEL[usualSort(params)], Object.entries(SORT_LABEL).filter(([id]) => id !== usualSort(params)))}
      ${shelf === SHELF.TBR ? '<button class="chip" data-do="shuffle">Pick one for me</button>' : ''}</div>`);
}

// ---------- collections ----------

const inOrder = (s) => s.books.toSorted((a, b) => (a.series_no ?? Infinity) - (b.series_no ?? Infinity) || a.title.localeCompare(b.title));
const isRead = (b) => b.status === STATUS.FINISHED;
const progress = (s) => { const read = s.books.filter(isRead).length; return s.total ? `${read} of ${s.total} read` : `${read} read`; };
const score = (books) => { const mean = meanRating(books); return mean === null ? '' : `★ ${mean.toFixed(1)}`; };
const line = (...words) => words.filter(Boolean).map(esc).join(' · ');
const VOLUMES = 12; // books shown for one series

/** Books standing close together, each turned a little. `wrap` puts a book's HTML in a link or a span. */
const pile = (books, wrap) => `<span class="pile">${books.map((b) => wrap(b, volume(b))).join('')}</span>`;
/** A series as a pile of books. Books you have not read are pale; a series without books is an empty outline. */
const seriesCell = (s) => `<a class="set" href="#/series/${s.id}">${s.books.length ? pile(inOrder(s).slice(0, VOLUMES), (b, html) => `<span class="${isRead(b) ? '' : 'unread'}">${html}</span>`) : '<span class="pile"><i></i></span>'}
  <strong>${esc(s.name)}</strong><small>${line(progress(s), score(s.books))}</small></a>`;

const FLOWERS = 16; // pictures in each set: flower-1.webp to flower-16.webp, and rose-1.webp to rose-16.webp
const MONTH_FLOWERS = [3, 8, 13, 2, 7, 12, 1, 6, 11, 16, 5, 10]; // the flower on each month's books, January first
const ROOM_BESIDE = 6; // with more years than this there is no room for flowers between them
const flowerPicture = (number) => picture(`${withRoses() ? 'rose' : 'flower'}-${number}.webp`);
/** The flower of a month. Roses are numbered like the months, and a month without books has a closed bud instead. */
const monthFlower = (month, hasBooks) => {
  if (!withRoses()) return flowerPicture(MONTH_FLOWERS[month - 1]);
  return hasBooks ? flowerPicture(month) : picture(`rose-bud-${month}.webp`);
};
const CUTS = 5; // the shapes a picture is cut in (.cut0 to .cut4 in style.css)
/** A favorite character next to a pressed flower. A picture is cut out by hand and the flower lies over it. A click shows the book instead of the flower, with your notes. */
const characterCell = (c) => {
  const { book } = c;
  const place = state.characters.indexOf(c); // in the order they were added, so characters next to each other get different flowers
  const when = book && (lastFinished(book) ? showDay(lastFinished(book)) : STATUS_LABEL[book.status]);
  return `<article class="person" data-do="turn-character"><div class="art${c.image_url ? ' pictured' : ''}">
    ${c.image_url ? `<span class="cut${place % CUTS}">${picture(c.image_url)}</span>` : ''}<span class="flower">${flowerPicture((place % FLOWERS) + 1)}</span></div>
    ${book ? `<div class="from">${bookLink(book, volume(book))}</div>` : ''}
    <div class="words"><h3><button data-do="turn-character" aria-expanded="false">${esc(c.name)}</button></h3>
      ${book ? `${bookLink(book, esc(book.title), 'title')}<small>${line(book.rating !== null && `★ ${book.rating}`, when)}</small>` : ''}
      <div class="about">${c.notes ? `<p>${esc(c.notes)}</p>` : ''}<button class="link" data-do="edit-character" data-id="${c.id}" aria-label="Edit ${esc(c.name)}">Edit</button></div></div></article>`;
};
const readOn = (book) => (book && (lastFinished(book) || book.reads[0]?.started_on)) || '';
/** The book you read last comes first, and characters of the same book stay together. */
const byReading = (a, b) => readOn(b.book).localeCompare(readOn(a.book)) || (a.book?.title ?? '').localeCompare(b.book?.title ?? '', 'vi') || a.name.localeCompare(b.name, 'vi');

/** The same story in two or more languages: a pile of the books, and a line for each language next to it. */
const storyCell = (books) => {
  const original = books.find((b) => b.original_language)?.original_language;
  const words = (b) => bookLink(b, `<strong>${esc(b.title)}</strong><small>${b.language ? `<em>${esc(b.language)}</em> ` : ''}${line(b.rating !== null && `★ ${b.rating}`, lastFinished(b) ? showDay(lastFinished(b)) : STATUS_LABEL[b.status])}</small>`);
  return `<article class="story">${pile(books, bookLink)}<div>${books.map(words).join('')}${original ? `<small>First written in ${esc(original)}</small>` : ''}</div></article>`;
};

const repeatCell = (b) => bookLink(b, `<b>${timesRead(b)}×</b>${volume(b)}<span><strong>${esc(b.title)}</strong><small>${esc(b.authors.join(', '))}</small>${b.reads.filter((r) => r.finished_on).map((r) => `<span>${showDay(r.finished_on)}</span>`).join('')}${b.read_before ? '<span>Once before this journal</span>' : ''}</span>`, 'again');

/** One line of the authors list, like the index at the back of a book. */
const authorCell = ({ name, books }) => `<a class="entry" href="${esc(link('library', { author: name }))}"><strong>${esc(name)}</strong><i></i><small>${score(books)}</small><b>${books.length}</b></a>`;

// `look` is the style of the list in style.css.
const COLLECTIONS = {
  [KIND.SERIES]: () => ({ look: 'sets', items: state.series, cell: seriesCell, minWidth: 290, rowHeight: 190, none: 'No series yet.' }),
  [KIND.CHARACTERS]: () => ({ look: 'people', items: state.characters.toSorted(byReading), cell: characterCell, minWidth: 285, rowHeight: 200, spread: true, none: 'No favorite characters yet.' }),
  [KIND.LANGUAGES]: () => ({ look: 'stories', items: sameStories(state.books), cell: storyCell, minWidth: 480, rowHeight: 190, spread: true, none: 'None yet. To add one, edit a book and choose "Same story as".' }),
  [KIND.REPEATS]: () => ({ look: 'agains', items: state.books.filter((b) => timesRead(b) > 1), cell: repeatCell, minWidth: 560, rowHeight: 175, none: 'No book read twice yet.' }),
  [KIND.FAVORITES]: () => ({ look: 'shelves favorites', fromEnvelope: true, items: state.books.filter((b) => b.favorite).sort(newestFirst), cell: (b) => card(b), minWidth: 285, rowHeight: 118, none: 'No books yet. Press "Choose books" to pick them.' }),
  [KIND.AUTHORS]: () => ({
    look: 'index', items: tally(state.books.flatMap((b) => b.authors)).map(([name]) => ({ name, books: state.books.filter((b) => b.authors.includes(name)) })), cell: authorCell, minWidth: 320, rowHeight: 24, none: 'No authors yet.',
  }),
};
const kindOf = (params) => (COLLECTIONS[params.get('kind')] ? params.get('kind') : KIND.SERIES);

export function collections(params) {
  const kind = kindOf(params);
  const add = { [KIND.SERIES]: ['edit-series', 'Add a series'], [KIND.CHARACTERS]: ['edit-character', 'Add a character'], [KIND.FAVORITES]: ['favorites-sheet', 'Choose books'] }[kind];
  return listPage(`<h1>Collections</h1>${add ? `<button class="btn primary" data-do="${add[0]}">${add[1]}</button>` : ''}`,
    `<div class="tools">${Object.entries(kindLabels()).map(([id, label]) => chip('kind', id, label, id === kind)).join('')}</div>`);
}

export function series(id) {
  const s = state.series.find((x) => x.id === id);
  if (!s) return `<div class="page">${empty('This series is not in your journal.')}</div>`;
  const finished = finishedReads(s.books);
  const authors = s.authors.length ? s.authors : tally(s.books.flatMap((b) => b.authors)).map(([name]) => name);
  const days = finished.length ? `Read from ${showDay(finished.at(-1).read.started_on ?? finished.at(-1).read.finished_on)} to ${showDay(finished[0].read.finished_on)}` : '';
  return listPage(`${back}<h1>${esc(s.name)}</h1><button class="btn" data-do="edit-series" data-id="${s.id}">Edit</button>`,
    `<p class="about-set">${line(authors.join(', '), progress(s), score(s.books), s.language, days)}</p>`);
}

// ---------- quotes ----------

const source = (q) => `<span class="source">${q.book ? bookLink(q.book, `${volume(q.book)}<span>${q.character_name ? `<small>${esc(q.character_name)}</small>` : ''}<strong>${esc(q.book.title)}</strong></span>`) : `<small>${esc(q.character_name)}</small>`}
  <small>${line(q.chapter && `Chapter ${q.chapter}`, q.page && `Page ${q.page}`)}</small></span>`;
const PICTURE = { HOUSE: 'M2.5 7.6 8 2.6l5.5 5M4 6.4v7h8v-7', PENCIL: 'M3 13l.7-2.9 7-7 2.2 2.2-7 7zM9.6 4.2l2.2 2.2' };
/** A small round button with a picture. `label` is what it does, for pointing at it and for screen readers. */
const pictureButton = (action, q, path, label, pressed = '') => `<button class="icon" data-do="${action}" data-id="${q.id}" aria-label="${label}" title="${label}" ${pressed}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg></button>`;
/** The pencil under a quote opens it to change. */
const editQuote = (q) => `<span class="links">${pictureButton('edit-quote', q, PICTURE.PENCIL, 'Edit')}</span>`;
/** The buttons under a quote: a house puts it on Home for today and is filled while it is there, then the pencil. */
const quoteButtons = (q) => `<span class="links">${pictureButton('home-quote', q, PICTURE.HOUSE, 'Show on Home', `aria-pressed="${q === chosenQuote()}"`)}${pictureButton('edit-quote', q, PICTURE.PENCIL, 'Edit')}</span>`;
const quoteCard = (q) => `<article class="quote"><a href="${link('quotes', { i: state.quotes.indexOf(q) })}"><p>${esc(q.quote)}</p></a><footer>${source(q)}${quoteButtons(q)}</footer></article>`;

export function quotes(params) {
  const all = state.quotes;
  const add = '<button class="btn primary" data-do="edit-quote">Add a quote</button>';
  if (!all.length) return `<div class="page"><div class="top"><h1>Quotes</h1>${add}</div>${empty('No quotes yet.')}</div>`;
  const view = params.get('view') ?? QUOTE_VIEW.ONE;
  const several = view === QUOTE_VIEW.SEVERAL;
  const buttons = `<button class="btn" data-do="set" data-name="view" data-value="${several ? QUOTE_VIEW.ONE : QUOTE_VIEW.SEVERAL}" aria-pressed="${several}">All quotes</button>${add}`;
  if (several) return listPage(`<h1>Quotes</h1>${buttons}`);
  const i = params.has('i') ? Math.min(Number(params.get('i')) || 0, all.length - 1) : all.indexOf(pickOfTheDay(all, today()));
  const q = all[i];
  return `<div class="page"><div class="top"><h1>Quotes</h1>${buttons}<small>${i + 1} of ${all.length}</small></div>
    <div class="big-quote" data-swipe>${vine()}${arrow('i', (i || all.length) - 1, 'Quote before', all.length > 1)}<div class="stage" data-at="${i}" data-count="${all.length}"><div class="slide"><p class="${quoteSize(q)}">${esc(q.quote)}</p><div class="row">${source(q)}${quoteButtons(q)}</div></div></div>${arrow('i', (i + 1) % all.length, 'Next quote', all.length > 1, true)}</div></div>`;
}

/** The long list on a page: its entries, how to draw one, and the least space one needs (in pixels). Null for pages without one. */
export function listOf({ page, id, params }) {
  if (page === 'library') return { look: 'shelves', items: libraryBooks(params), cell: (b) => card(b), minWidth: 285, rowHeight: 118, none: 'No book found.' };
  if (page === 'collections') return COLLECTIONS[kindOf(params)]();
  if (page === 'series') {
    const s = state.series.find((x) => x.id === id);
    return s && { look: 'shelves', items: inOrder(s), cell: (b) => card(b, b.series_no ? `Book ${b.series_no}` : ''), minWidth: 285, rowHeight: 118, none: 'No books yet. Edit a book to put it in this series.' };
  }
  if (page === 'quotes' && params.get('view') === QUOTE_VIEW.SEVERAL) return { look: 'wall', items: state.quotes, cell: quoteCard, minWidth: 330, rowHeight: 215, none: 'No quotes yet.' };
  return null;
}

// ---------- one book ----------

const dates = (r) => {
  if (!r.finished_on) return `Since ${showDay(r.started_on)}`;
  if (!r.started_on) return showDay(r.finished_on);
  return `${showDay(r.started_on)} to ${showDay(r.finished_on)} · ${plural(daysBetween(r.started_on, r.finished_on), 'day')}`;
};

function lookupPanel(b) {
  if (isLookingUp(b)) return '<p class="notice">Looking up the details and the cover. This can take two minutes.</p>';
  const ask = (words, button) => `<p class="notice"><span>${words}</span> <button class="btn" data-do="look-up" data-id="${b.id}">${button}</button></p>`;
  if (b.lookup_status === LOOKUP.NOT_FOUND) return ask('I could not find this book. Check the title or add the author, then', 'Try again');
  if (b.lookup_status === LOOKUP.FAILED) return ask(`The lookup stopped: ${esc(b.lookup_error)}`, 'Try again');
  if (b.lookup_status === LOOKUP.PENDING) return ask('The lookup was cut off.', 'Try again');
  if (b.lookup_status === LOOKUP.NONE) return ask('Find the cover, characters and other details.', 'Look up details');
  if (!b.cover_url) return ask(`The details are in, but there is no cover yet. ${esc(b.lookup_error)}`, 'Search again');
  return '';
}

export function book(id) {
  const b = bookById(id);
  if (!b) return `<div class="page">${empty('This book is not in your journal.')}</div>`;
  const facts = [
    ['Series', b.series && `<a href="#/series/${b.series.id}">${esc(b.series.name)}</a>${b.series_no ? ` · book ${b.series_no}` : ''}`],
    ['Characters', chips(b.main_characters)],
    ['Genre', chips(b.genres, (genre) => link('library', { genre }))],
    ['Language', esc(b.language)], ['Format', esc(b.format)], ['Pages', b.pages], ['First published', b.release_year],
    ['Original', line(b.original_title, b.original_language)],
  ].filter(([, v]) => v);
  const twins = b.work_id ? state.books.filter((x) => x.work_id === b.work_id && x.id !== b.id) : [];
  const people = state.characters.filter((c) => c.book_id === b.id);
  return `<article class="${b.favorite ? 'book favorite-book' : 'book'}">
    ${back}<div class="side">${b.favorite ? volume(b, cornerHearts) : volume(b)}<button class="btn" data-do="cover" data-id="${b.id}">Change cover</button></div>
    <div><h1>${esc(b.title)}${b.favorite ? heart() : ''}</h1><p class="by">${b.authors.map((name) => `<a href="${esc(link('library', { author: name }))}">${esc(name)}</a>`).join(', ')}</p>
      <div class="row"><select data-do-change="shelf" data-id="${b.id}" aria-label="Shelf">${SHELVES.map(([v, l]) => `<option value="${v}" ${v === b.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${b.status === STATUS.READING ? `<button class="btn primary" data-do="finish" data-id="${b.id}">Mark as finished</button>` : ''}
        <button class="btn" data-do="edit" data-id="${b.id}">Edit</button></div>
      ${lookupPanel(b)}
      ${b.rating === null ? '' : `<p class="score"><b class="n">${b.rating}</b> <small>out of ${MAX_RATING}</small></p>`}
      ${b.description ? `<p>${esc(b.description)}</p>` : ''}
      <dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>
    <div class="extras">
      <section><h2>Dates</h2>${b.read_before ? '<p><small>You had read this before the dates below.</small></p>' : ''}
        <ul class="list">${b.reads.map((r) => `<li><button data-do="edit-read" data-id="${b.id}" data-read="${r.id}">${dates(r)}</button></li>`).join('')}</ul><button class="link" data-do="edit-read" data-id="${b.id}">Add dates</button></section>
      ${b.notes ? `<section><h2>Notes</h2><p class="notes">${esc(b.notes)}</p></section>` : ''}
      ${twins.length ? `<section><h2>Also read as</h2><div class="few">${twins.map((x) => card(x, x.language ?? '')).join('')}</div></section>` : ''}
      ${people.length ? `<section><h2>Favorite characters</h2><div class="few people">${people.map(characterCell).join('')}</div></section>` : ''}
      <section><h2>Quotes</h2>${b.quotes.map((q) => `<blockquote><p>${esc(q.quote)}</p><footer><small>${line(q.character_name, q.chapter && `Chapter ${q.chapter}`, q.page && `Page ${q.page}`)}</small>${editQuote(q)}</footer></blockquote>`).join('')}<button class="link" data-do="edit-quote" data-book="${b.id}">Add a quote</button></section>
      <section><h2>Photos</h2><div class="photos">${b.photos.map((url) => `<figure><a href="${esc(url)}" target="_blank" rel="noopener">${picture(url)}</a><button class="icon" data-do="remove-photo" data-id="${b.id}" data-url="${esc(url)}" aria-label="Remove photo">✕</button></figure>`).join('')}</div>
        <label class="link">Add a photo<input type="file" accept="image/*" hidden data-do-change="photo" data-id="${b.id}"></label></section>
    </div></article>`;
}

// ---------- stats and calendar ----------

const tile = (value, label) => `<div class="tile"><b class="n">${value}</b><small>${label}</small></div>`;

/** How the yearly goal is going, in words. */
function goalWords(goal, done) {
  if (done >= goal.target) return 'goal reached';
  const pace = goalPace(done, goal.target, goal.year, today());
  return pace ? `${plural(Math.abs(pace), 'book')} ${pace > 0 ? 'ahead of' : 'behind'} your goal` : 'right on pace';
}

export function stats(params) {
  const finished = finishedReads(state.books);
  const years = yearsOf(finished);
  if (!years.length) return `<div class="page"><h1>Stats</h1>${empty('Finish a book to see your stats.')}</div>`;
  const year = params.get('year') === ALL_YEARS ? null : Number(params.get('year')) || years[0];
  const reads = year ? readsInYear(finished, year) : finished;
  const books = [...new Set(reads.map((r) => r.book))];
  const rated = books.filter((b) => b.rating !== null);
  const timed = reads.filter(({ read }) => read.started_on).map(({ read }) => daysBetween(read.started_on, read.finished_on));
  const withPages = reads.filter(({ book: b }) => b.pages);
  const mean = meanRating(rated);
  const days = median(timed);
  const ratings = tally(rated.map((b) => Math.floor(b.rating)));
  const goal = state.goals.find((g) => g.year === year);
  const perYear = years.slice(0, YEARS_ON_CHART).toReversed().map((y, i, shown) => {
    const flower = (n) => flowerPicture(((i * 3 + n) % FLOWERS) + 1);
    return { label: String(y), name: String(y), flower: flower(0), beside: shown.length > ROOM_BESIDE ? [] : [flower(6), flower(10), flower(13)], reads: readsInYear(finished, y) };
  });
  const byMonth = allMonths.map((m) => {
    const finishedThen = reads.filter(({ read }) => monthOf(read.finished_on) === m);
    return { label: monthName(m, 'narrow'), name: monthName(m), flower: monthFlower(m, finishedThen.length > 0), toCome: year === yearOf(today()) && m > monthOf(today()), reads: finishedThen };
  });
  const pages = withPages.reduce((n, { book: b }) => n + b.pages, 0);
  const views = {
    [STATS_VIEW.TIME]: () => `<div class="facts">${tile(reads.length, goal ? `finished of ${goal.target}, ${goalWords(goal, reads.length)}` : 'books finished')}${languageCounts(reads)}${tile(mean === null ? '–' : mean.toFixed(1), 'average rating')}${tile(days === null ? '–' : Math.round(days), 'days for a typical book')}
        ${pages ? tile(pages.toLocaleString('en-US'), `pages, from the ${withPages.length} with a page count`) : ''}</div>
      ${year ? bookPiles(`Finished each month of ${year}`, byMonth) : languageColumns('Finished each year', perYear)}`,
    [STATS_VIEW.BEST]: () => (rated.length ? `<figure class="chart"><figcaption>Your top ${Math.min(TOP, rated.length)}</figcaption><ol class="best">${rated.toSorted(SORTERS[SORT.RATING]).slice(0, TOP).map((b, i) => `<li>${bookLink(b, `${volume(b)}<b class="n">${i + 1}</b><span><strong>${esc(b.title)}</strong><small>★ ${b.rating}</small></span>`)}</li>`).join('')}</ol></figure>
      ${columns('All Ratings', Array.from({ length: MAX_RATING }, (_, i) => [String(i + 1), ratings.find(([r]) => r === i + 1)?.[1] ?? 0]), { hint: '7 also counts 7.25, 7.5 and 7.75.' })}` : empty('No ratings yet.')),
    [STATS_VIEW.TASTE]: () => `${bars('Top genres', tally(books.flatMap((b) => b.genres)).slice(0, TOP), { href: (genre) => link('library', { genre }) })}
      ${bars('Top authors', tally(books.flatMap((b) => b.authors)).slice(0, TOP), { href: (author) => link('library', { author }) })}
      ${bars('Format', tally(books.map((b) => b.format).filter(Boolean)))}` || empty('No genres or authors yet.'),
  };
  const view = views[params.get('show')] ? params.get('show') : STATS_VIEW.TIME;
  const label = { [STATS_VIEW.TIME]: year ? 'Month by month' : 'Year by year', [STATS_VIEW.BEST]: 'Best books', [STATS_VIEW.TASTE]: 'Genres and authors' };
  const at = years.indexOf(year);
  return `<div class="page stats"><div class="top"><h1>${year ?? 'All Years'}</h1>
      ${year ? arrow('year', years[at + 1] ?? '', 'Year before', at < years.length - 1) + arrow('year', years[at - 1] ?? '', 'Next year', at > 0, true) : ''}${chip('year', year ? ALL_YEARS : years[0], 'All Years', !year)}<i></i>
      ${year ? `<button class="btn" data-do="goal" data-id="${year}">${goal ? 'Change the goal' : 'Set a goal'}</button>` : ''}<a class="btn" href="#/calendar">Calendar</a></div>
    <div class="tools">${Object.entries(label).map(([id, text]) => chip('show', id, text, id === view)).join('')}</div>
    <div class="charts ${view}">${views[view]()}</div></div>`;
}

export function calendar(params) {
  const now = today();
  const [year, month] = (params.get('month') ?? now.slice(0, 7)).split('-').map(Number);
  const { weekday, days } = calendarMonth(state.books, year, month, now);
  const move = (n) => new Date(Date.UTC(year, month - 1 + n)).toISOString().slice(0, 7);
  return `<div class="page"><div class="top">${back}<h1>${monthName(month)} ${year}</h1>${arrow('month', move(-1), 'Month before')}${arrow('month', move(1), 'Next month', true, true)}</div>
    <div class="weekdays">${WEEKDAYS.map((d) => `<small>${d}</small>`).join('')}</div>
    <div class="calendar" data-swipe>${'<span></span>'.repeat(weekday)}${days.map((d) => `
      <div class="day ${d.day === now ? 'today' : ''} ${d.reading.length ? 'busy' : ''}" ${d.reading.length ? `data-tip="${esc(`Reading:\n${d.reading.map((b) => b.title).join('\n')}`)}" tabindex="0"` : ''}>
        <small>${Number(d.day.slice(8))}</small>${d.finished.map((b) => `<a href="#/book/${b.id}" title="${esc(b.title)}" aria-label="${esc(b.title)}">${cover(b)}</a>`).join('')}</div>`).join('')}</div>
    <small>A cover is a book you finished that day. Point at or tap a lighter day to see what you were reading.</small></div>`;
}
