// The pages. Each one returns its HTML from the journal in memory; app.js handles the taps.
import { bars, columns, languageColumns } from './charts.js';
import { bookById, isLookingUp, missingCovers, missingDetails, reading, state } from './data.js';
import { FORMAT, LOOKUP, MAX_RATING, STATUS, STATUS_LABEL } from './rules.js';
import { MONTHS_IN_YEAR, average, calendarMonth, daysBetween, finishedReads, goalPace, monthOf, pickOfTheDay, readsInYear, tally, today, yearOf, yearsOf } from './stats.js';
import { MONTH_EMOJI, SHELVES, bookLink, chips, cover, empty, esc, grid, monthName, plain, rating, showDay } from './ui.js';

const FAVORITE_RATING = 9;
const TOP = 10;
const RECENT = 6;
const YEARS_ON_CHART = 8;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
export const TAB = { READING: 'reading', FINISHED: 'finished', TBR: 'tbr', FAVORITES: 'favorites', YEARS: 'years', AUTHORS: 'authors', STOPPED: 'stopped' };
export const SORT = { NEWEST: 'newest', RATING: 'rating', TITLE: 'title', AUTHOR: 'author' };

const allMonths = Array.from({ length: MONTHS_IN_YEAR }, (_, i) => i + 1);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const link = (path, params) => `#/${path}?${new URLSearchParams(params)}`;
const quoteCard = (q, withBook = true) => `<blockquote class="quote" data-do="edit-quote" data-id="${q.id}" tabindex="0" role="button">
  <p>${esc(q.quote)}</p>
  <footer>${q.character_name ? `<span>— ${esc(q.character_name)}</span>` : ''}${withBook && q.book ? `<cite>${esc(q.book.title)}</cite>` : ''}
  ${q.chapter ? `<small>Chapter ${esc(q.chapter)}</small>` : ''}${q.page ? `<small>Page ${esc(q.page)}</small>` : ''}</footer></blockquote>`;

const dates = (r) => {
  if (!r.finished_on) return `Since ${showDay(r.started_on)}`;
  if (!r.started_on) return showDay(r.finished_on);
  return `${showDay(r.started_on)} → ${showDay(r.finished_on)} · ${plural(daysBetween(r.started_on, r.finished_on), 'day')}`;
};

// ---------- home ----------

function goalPanel(finished) {
  const year = yearOf(today());
  const done = readsInYear(finished, year).length;
  const goal = state.goals.find((g) => g.year === year);
  if (!goal) return `<section class="panel goal"><div><h2>${year}</h2><p><b class="big">${done}</b> finished</p></div><button class="btn" data-do="goal" data-id="${year}">Set a goal</button></section>`;
  const pace = goalPace(done, goal.target, year, today());
  let words = 'Right on pace';
  if (done >= goal.target) words = 'Goal reached! 🎉';
  else if (pace) words = `${plural(Math.abs(pace), 'book')} ${pace > 0 ? 'ahead' : 'behind'}`;
  return `<section class="panel goal"><div><h2>${year} goal</h2><p><b class="big">${done}</b> of ${goal.target}</p><small>${words}</small></div>
    <div class="ring" style="--done:${Math.min(100, (done / goal.target) * 100)}" role="img" aria-label="${Math.round((done / goal.target) * 100)} percent">🍄</div>
    <button class="btn" data-do="goal" data-id="${year}">Change</button></section>`;
}

export function home() {
  const finished = finishedReads(state.books);
  const now = reading();
  const quote = pickOfTheDay(state.quotes, today());
  const pick = pickOfTheDay(state.books.filter((b) => b.status === STATUS.TBR), today());
  if (!state.books.length) {
    return `<h1>Book Journal</h1>${empty('🍄', 'Your journal is empty.')}
      <p class="center"><a class="btn primary" href="#/settings">Import from Notion</a> <button class="btn" data-do="add">Add a book</button></p>`;
  }
  const left = missingDetails().length;
  return `<h1>Book Journal</h1>
    ${left > 1 ? `<p class="notice">✨ ${left} books have no cover or details yet. <a href="#/settings">Fill them all in at once</a></p>` : ''}
    <section><h2>👓 Reading now</h2>${now.length ? `<div class="now">${now.map((b) => `<article class="panel">
      ${bookLink(b, cover(b, 'small'))}<div>${bookLink(b, `<strong>${esc(b.title)}</strong>`)}<small>${esc(b.authors.join(', '))}</small>
      ${b.reads[0]?.started_on && !b.reads[0].finished_on ? `<small>Day ${daysBetween(b.reads[0].started_on, today())}</small>` : ''}
      <button class="btn" data-do="finish" data-id="${b.id}">Mark as finished</button></div></article>`).join('')}</div>` : empty('📖', 'Nothing open right now.')}</section>
    <div class="two">${goalPanel(finished)}
    ${pick ? `<section class="panel pick">${bookLink(pick, cover(pick, 'small'))}<div><h2>🎲 Next up?</h2>${bookLink(pick, `<strong>${esc(pick.title)}</strong>`)}<small>${esc(pick.authors.join(', '))}</small>
      <div class="row"><button class="btn" data-do="start" data-id="${pick.id}">Start reading</button><button class="btn" data-do="shuffle">Another</button></div></div></section>` : ''}</div>
    ${quote ? `<section><h2>🐳 Quote of the day</h2>${quoteCard(quote)}</section>` : ''}
    ${finished.length ? `<section><h2>🌸 Just finished</h2><div class="grid">${finished.slice(0, RECENT).map(({ book, read }) => bookLink(book, `${cover(book)}<strong>${esc(book.title)}</strong><small class="line">${rating(book)}<span>${showDay(read.finished_on, { day: 'numeric', month: 'short' })}</span></small>`, 'card')).join('')}</div></section>` : ''}`;
}

// ---------- library ----------

const lastFinished = (b) => b.reads.find((r) => r.finished_on)?.finished_on ?? '';
const SORTERS = {
  [SORT.NEWEST]: (a, b) => lastFinished(b).localeCompare(lastFinished(a)) || (b.reads[0]?.started_on ?? '').localeCompare(a.reads[0]?.started_on ?? '') || b.created_at.localeCompare(a.created_at),
  [SORT.RATING]: (a, b) => (b.rating ?? -1) - (a.rating ?? -1),
  [SORT.TITLE]: (a, b) => a.title.localeCompare(b.title, 'vi'),
  [SORT.AUTHOR]: (a, b) => (a.authors[0] ?? '\uffff').localeCompare(b.authors[0] ?? '\uffff', 'vi'),
};
const TAB_FILTER = {
  [TAB.READING]: (b) => b.status === STATUS.READING,
  [TAB.FINISHED]: (b) => b.status === STATUS.FINISHED,
  [TAB.TBR]: (b) => b.status === STATUS.TBR,
  [TAB.STOPPED]: (b) => b.status === STATUS.STOPPED,
  [TAB.FAVORITES]: (b) => b.favorite || b.rating >= FAVORITE_RATING,
};
const matches = (b, q) => plain([b.title, b.original_title, ...b.authors, ...b.main_characters, ...b.genres, b.series?.name].join(' ')).includes(plain(q));

function yearShelves(params) {
  const finished = finishedReads(state.books);
  const years = yearsOf(finished);
  if (!years.length) return empty('📅', 'No finished books yet.');
  const year = Number(params.get('year')) || years[0];
  const reads = readsInYear(finished, year);
  return `<div class="tabs sub">${years.map((y) => `<a href="${link('library', { tab: TAB.YEARS, year: y })}" ${y === year ? 'aria-current="page"' : ''}>${y}</a>`).join('')}</div>
    ${allMonths.toReversed().map((m) => [m, reads.filter(({ read }) => monthOf(read.finished_on) === m)]).filter(([, list]) => list.length).map(([m, list]) => `
      <section><h2>${MONTH_EMOJI[m - 1]} ${monthName(m)} <small>${list.length}</small></h2>${grid(list.map((x) => x.book))}</section>`).join('') || empty('📅', `Nothing finished in ${year}.`)}`;
}

function authorList(q) {
  const authors = tally(state.books.flatMap((b) => b.authors)).filter(([name]) => plain(name).includes(plain(q)));
  return authors.length ? `<ul class="list">${authors.map(([name, n]) => `<li><a href="${esc(link('author', { name }))}"><strong>${esc(name)}</strong><small>${plural(n, 'book')}</small></a></li>`).join('')}</ul>` : empty('👤', 'No author found.');
}

/** The part of the library under the search box, redrawn while you type. */
export function libraryResults(params) {
  const tab = params.get('tab') || TAB.READING;
  const q = params.get('q') || '';
  if (tab === TAB.YEARS) return yearShelves(params);
  if (tab === TAB.AUTHORS) return authorList(q);
  const has = (name, test) => (b) => !params.get(name) || test(b, params.get(name));
  // A search looks through the whole library, not only the open shelf.
  const books = state.books
    .filter((b) => (q ? matches(b, q) : TAB_FILTER[tab](b)))
    .filter(has('language', (b, v) => b.language === v)).filter(has('format', (b, v) => b.format === v)).filter(has('genre', (b, v) => b.genres.includes(v)))
    .sort(SORTERS[params.get('sort')] ?? SORTERS[SORT.NEWEST]);
  if (!books.length) return empty('📚', q ? 'No book found.' : 'Nothing on this shelf.');
  const note = (b) => (q && b.status !== tab ? STATUS_LABEL[b.status] : '');
  return `<p class="count">${plural(books.length, 'book')}</p>${grid(books, note)}`;
}

export function library(params) {
  const tab = params.get('tab') || TAB.READING;
  const tabs = [[TAB.READING, '👓 Reading'], [TAB.FINISHED, '📖 Bookshelf'], [TAB.TBR, '🔖 TBR'], [TAB.FAVORITES, '❤️ Favorites'], [TAB.YEARS, '📅 By year'], [TAB.AUTHORS, '👤 Authors'], [TAB.STOPPED, '💤 Stopped']]
    .filter(([id]) => id !== TAB.STOPPED || state.books.some(TAB_FILTER[TAB.STOPPED]));
  const filter = (name, label, values) => `<select data-filter="${name}" aria-label="${label}"><option value="">${label}</option>${values.map((v) => `<option ${params.get(name) === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const names = (key) => tally(state.books.flatMap((b) => b[key] ?? [])).map(([v]) => v);
  const sorts = [[SORT.NEWEST, 'Newest first'], [SORT.RATING, 'Best rated'], [SORT.TITLE, 'Title'], [SORT.AUTHOR, 'Author']];
  return `<h1>🍄 Library</h1>
    <div class="tabs">${tabs.map(([id, label]) => `<a href="${link('library', { tab: id })}" ${id === tab ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</div>
    ${tab === TAB.YEARS ? '' : `<div class="filters"><input type="search" data-filter="q" placeholder="Search title, author, character…" aria-label="Search" value="${esc(params.get('q') || '')}">
    ${tab === TAB.AUTHORS ? '' : `${filter('language', 'Language', names('language'))}${filter('format', 'Format', Object.values(FORMAT))}${filter('genre', 'Genre', names('genres'))}
      <select data-filter="sort" aria-label="Sort">${sorts.map(([v, l]) => `<option value="${v}" ${params.get('sort') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`}</div>`}
    ${tab === TAB.FAVORITES ? `<p class="count">Books with a ❤️, and everything you rated ${FAVORITE_RATING} or higher.</p>` : ''}
    <div id="results">${libraryResults(params)}</div>`;
}

export function author(params) {
  const name = params.get('name');
  const books = state.books.filter((b) => b.authors.includes(name)).sort(SORTERS[SORT.NEWEST]);
  return `<h1>${esc(name)}</h1><p class="count">${plural(books.length, 'book')}</p>${grid(books, (b) => STATUS_LABEL[b.status])}`;
}

// ---------- one book ----------

function lookupPanel(b) {
  if (isLookingUp(b)) return '<p class="notice">🔎 Looking up the details and the cover. This can take two minutes.</p>';
  const ask = (words, button) => `<p class="notice">${words} <button class="btn" data-do="look-up" data-id="${b.id}">${button}</button></p>`;
  if (b.lookup_status === LOOKUP.NOT_FOUND) return ask('I could not find this book. Check the title or add the author, then', 'Try again');
  if (b.lookup_status === LOOKUP.FAILED) return ask(`The lookup stopped: ${esc(b.lookup_error)}`, 'Try again');
  if (b.lookup_status === LOOKUP.PENDING) return ask('The lookup was cut off.', 'Try again');
  if (b.lookup_status === LOOKUP.NONE) return ask('✨ Find the cover, characters and other details.', 'Look up');
  if (!b.cover_url) return ask(`The details are in, but there is no cover yet. ${esc(b.lookup_error)}`, 'Search again');
  return '';
}

export function book(id) {
  const b = bookById(id);
  if (!b) return empty('🍂', 'This book is not in your journal.');
  const facts = [
    ['Author', chips(b.authors, (name) => link('author', { name }))],
    ['Series', b.series && `<a href="#/series">${esc(b.series.name)}</a>${b.series_no ? ` · book ${b.series_no}` : ''}`],
    ['Genre', chips(b.genres, (genre) => link('library', { tab: b.status, genre }))],
    ['Characters', chips(b.main_characters)],
    ['Language', esc(b.language)], ['Format', esc(b.format)], ['Pages', b.pages], ['First published', b.release_year],
    ['Original', esc([b.original_title, b.original_language].filter(Boolean).join(' · '))],
  ].filter(([, v]) => v);
  const twins = b.work_id ? state.books.filter((x) => x.work_id === b.work_id && x.id !== b.id) : [];
  const people = state.characters.filter((c) => c.book_id === b.id);
  return `<article class="book">
    <div class="side">${cover(b, 'large')}<button class="btn" data-do="cover" data-id="${b.id}">Change cover</button></div>
    <div>
      <h1>${esc(b.title)}</h1>
      <div class="row"><select data-do-change="shelf" data-id="${b.id}" aria-label="Shelf">${SHELVES.map(([v, l]) => `<option value="${v}" ${v === b.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${b.status === STATUS.READING ? `<button class="btn primary" data-do="finish" data-id="${b.id}">Mark as finished</button>` : ''}
        <button class="btn" data-do="heart" data-id="${b.id}" aria-pressed="${b.favorite}" aria-label="Favorite">${b.favorite ? '❤️' : '🤍'}</button>
        <button class="btn" data-do="edit" data-id="${b.id}">Edit</button></div>
      ${lookupPanel(b)}
      ${b.rating === null ? '' : `<p class="score"><b class="big">★ ${b.rating}</b> of ${MAX_RATING}</p>`}
      ${b.description ? `<p class="about">${esc(b.description)}</p>` : ''}
      <dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <section><h2>Dates</h2>${b.read_before ? '<p class="count">You had read this before the dates below.</p>' : ''}
        <ul class="list">${b.reads.map((r) => `<li><button data-do="edit-read" data-id="${b.id}" data-read="${r.id}">${dates(r)}</button></li>`).join('')}</ul>
        <button class="btn" data-do="edit-read" data-id="${b.id}">Add dates</button></section>
      ${b.notes ? `<section><h2>Notes</h2><p class="notes">${esc(b.notes)}</p></section>` : ''}
      ${twins.length ? `<section><h2>🌍 Also read as</h2>${grid(twins, (x) => x.language ?? '')}</section>` : ''}
      ${people.length ? `<section><h2>💞 Favorite characters</h2><div class="people">${people.map(person).join('')}</div></section>` : ''}
      <section><h2>🐳 Quotes</h2>${b.quotes.map((q) => quoteCard(q, false)).join('')}<button class="btn" data-do="edit-quote" data-book="${b.id}">Add a quote</button></section>
      <section><h2>Photos</h2><div class="photos">${b.photos.map((url) => `<figure><a href="${esc(url)}" target="_blank" rel="noopener"><img src="${esc(url)}" alt="" loading="lazy"></a><button class="icon" data-do="remove-photo" data-id="${b.id}" data-url="${esc(url)}" aria-label="Remove photo">✕</button></figure>`).join('')}</div>
        <label class="btn">Add a photo<input type="file" accept="image/*" hidden data-do-change="photo" data-id="${b.id}"></label></section>
    </div></article>`;
}

// ---------- stats and calendar ----------

const tile = (value, label) => `<div class="tile"><b>${value}</b><small>${label}</small></div>`;

export function stats(params) {
  const finished = finishedReads(state.books);
  const years = yearsOf(finished);
  if (!years.length) return `<h1>📊 Stats</h1>${empty('📊', 'Finish a book to see your stats.')}`;
  const year = params.get('year') === 'all' ? null : Number(params.get('year')) || years[0];
  const reads = year ? readsInYear(finished, year) : finished;
  const books = [...new Set(reads.map((r) => r.book))];
  const rated = books.filter((b) => b.rating !== null);
  const timed = reads.filter(({ read }) => read.started_on).map(({ read }) => daysBetween(read.started_on, read.finished_on));
  const withPages = reads.filter(({ book: b }) => b.pages);
  const mean = average(rated.map((b) => b.rating));
  const days = average(timed);
  const ratings = tally(rated.map((b) => Math.floor(b.rating)));
  const perYear = years.slice(0, YEARS_ON_CHART).toReversed().map((y) => ({ label: String(y), name: String(y), reads: readsInYear(finished, y) }));
  return `<h1>📊 Stats</h1>
    <div class="tabs"><a href="#/stats?year=all" ${year ? '' : 'aria-current="page"'}>All time</a>${years.map((y) => `<a href="#/stats?year=${y}" ${y === year ? 'aria-current="page"' : ''}>${y}</a>`).join('')}<a href="#/calendar">📅 Calendar</a></div>
    <div class="tiles">${tile(reads.length, 'finished')}${tile(mean === null ? '–' : mean.toFixed(1), 'average rating')}${tile(days === null ? '–' : Math.round(days), 'days per book')}
      ${withPages.length ? tile(withPages.reduce((n, { book: b }) => n + b.pages, 0).toLocaleString('en-US'), `pages, from the ${withPages.length} with a page count`) : ''}</div>
    <div class="charts">
      ${year ? languageColumns(`Finished each month of ${year}`, allMonths.map((m) => ({ label: monthName(m, 'narrow'), name: monthName(m), reads: reads.filter(({ read }) => monthOf(read.finished_on) === m) })))
    : languageColumns('Finished each year', perYear)}
      ${rated.length ? columns('Your ratings (7 means 7 to 7.99)', Array.from({ length: MAX_RATING }, (_, i) => [String(i + 1), ratings.find(([r]) => r === i + 1)?.[1] ?? 0])) : ''}
      ${bars('Top genres', tally(books.flatMap((b) => b.genres)).slice(0, TOP))}
      ${bars('Top authors', tally(books.flatMap((b) => b.authors)).slice(0, TOP), { href: (name) => link('author', { name }) })}
      ${bars('Format', tally(books.map((b) => b.format).filter(Boolean)))}
    </div>
    ${rated.length ? `<section><h2>🏆 Best rated</h2>${grid(rated.toSorted(SORTERS[SORT.RATING]).slice(0, RECENT))}</section>` : ''}`;
}

export function calendar(params) {
  const now = today();
  const [year, month] = (params.get('month') || now.slice(0, 7)).split('-').map(Number);
  const { weekday, days } = calendarMonth(state.books, year, month, now);
  const move = (n) => { const d = new Date(Date.UTC(year, month - 1 + n)); return `#/calendar?month=${d.toISOString().slice(0, 7)}`; };
  const done = [...new Set(days.flatMap((d) => d.finished))];
  return `<h1>📅 Calendar</h1>
    <div class="month"><a class="btn" href="${move(-1)}" aria-label="Month before">‹</a><h2>${MONTH_EMOJI[month - 1]} ${monthName(month)} ${year}</h2><a class="btn" href="${move(1)}" aria-label="Next month">›</a></div>
    <div class="calendar">${WEEKDAYS.map((d) => `<b>${d}</b>`).join('')}${'<span></span>'.repeat(weekday)}${days.map((d) => `
      <div class="day ${d.day === now ? 'today' : ''} ${d.reading.length ? 'busy' : ''}" ${d.reading.length ? `data-tip="${esc(`Reading:\n${d.reading.map((b) => b.title).join('\n')}`)}" tabindex="0"` : ''}>
        <small>${Number(d.day.slice(8))}</small>${d.finished.map((b) => bookLink(b, cover(b, 'tiny'))).join('')}${d.reading.length ? `<i>${d.reading.length}</i>` : ''}</div>`).join('')}</div>
    <p class="count">A cover is a book you finished that day. The small number is how many books you were reading.</p>
    ${done.length ? `<section><h2>Finished in ${monthName(month)} <small>${done.length}</small></h2>${grid(done)}</section>` : ''}`;
}

// ---------- collections ----------

export function more() {
  const rows = [['quotes', '🐳', 'Quotes', state.quotes.length], ['series', '🌷', 'Series', state.series.length], ['characters', '💞', 'Favorite characters', state.characters.length],
    ['languages', '🌍', 'Multi-language reads', works().length], ['repeats', '🔄', 'Repeat reads', repeatBooks().length], ['calendar', '📅', 'Calendar', ''], ['settings', '⚙️', 'Settings and import', '']];
  return `<h1>More</h1><ul class="list big">${rows.map(([to, emoji, name, n]) => `<li><a href="#/${to}"><strong>${emoji} ${name}</strong><small>${n}</small></a></li>`).join('')}</ul>`;
}

export const quotes = () => `<h1>🐳 Quotes</h1><p><button class="btn primary" data-do="edit-quote">Add a quote</button></p>
  ${state.quotes.length ? `<div class="quotes">${state.quotes.map((q) => quoteCard(q)).join('')}</div>` : empty('🐳', 'No quotes yet.')}`;

export function series() {
  return `<h1>🌷 Series</h1><p><button class="btn primary" data-do="edit-series">Add a series</button></p>${state.series.map((s) => {
    const read = s.books.filter((b) => b.status === STATUS.FINISHED).length;
    const books = s.books.toSorted((a, b) => (a.series_no ?? Infinity) - (b.series_no ?? Infinity) || a.title.localeCompare(b.title));
    return `<section class="panel"><div class="row spread"><h2>${esc(s.name)}</h2><button class="btn" data-do="edit-series" data-id="${s.id}">Edit</button></div>
      <p>${s.total ? `${read} of ${s.total} read` : `${read} read`}</p>${s.total ? `<div class="meter"><i style="width:${Math.min(100, (read / s.total) * 100)}%"></i></div>` : ''}
      <div class="strip">${books.map((b) => bookLink(b, cover(b, 'small'), b.status === STATUS.FINISHED ? '' : 'unread')).join('')}</div></section>`;
  }).join('') || empty('🌷', 'No series yet.')}`;
}

const person = (c) => `<button class="person" data-do="edit-character" data-id="${c.id}">${c.image_url ? `<img src="${esc(c.image_url)}" alt="" loading="lazy">` : '<span>💞</span>'}<strong>${esc(c.name)}</strong><small>${esc(c.book?.title ?? '')}</small></button>`;
export const characters = () => `<h1>💞 Favorite characters</h1><p><button class="btn primary" data-do="edit-character">Add a character</button></p>
  ${state.characters.length ? `<div class="people">${state.characters.map(person).join('')}</div>` : empty('💞', 'No characters yet.')}`;

const works = () => Object.values(Object.groupBy(state.books.filter((b) => b.work_id), (b) => b.work_id)).filter((list) => list.length > 1);
export const languages = () => `<h1>🌍 Multi-language reads</h1><p class="count">The same story in more than one language. To add one, edit a book and choose "Same story as".</p>
  ${works().map((list) => `<section class="panel"><h2>${esc(list[0].authors.join(', '))}</h2>${list.find((b) => b.original_language) ? `<p>Original language: ${esc(list.find((b) => b.original_language).original_language)}</p>` : ''}${grid(list, (b) => b.language ?? '')}</section>`).join('') || empty('🌍', 'None yet.')}`;

const repeatBooks = () => state.books.filter((b) => b.reads.filter((r) => r.finished_on).length + (b.read_before ? 1 : 0) > 1);
export const repeats = () => `<h1>🔄 Repeat reads</h1>${repeatBooks().length ? grid(repeatBooks(), (b) => `${b.reads.filter((r) => r.finished_on).length + (b.read_before ? 1 : 0)} times`) : empty('🔄', 'None yet.')}`;

// ---------- settings ----------

export function settings({ email, theme, bulk }) {
  const left = missingDetails().length;
  const bare = missingCovers().length;
  const themes = [['', 'Same as the phone'], ['light', '☀️ Light'], ['dark', '🌙 Dark']];
  return `<h1>⚙️ Settings</h1>
    <section class="panel"><h2>📥 Import from Notion</h2><p>In Notion, open Reading Journal → ••• → Export → Markdown & CSV, with subpages. Then choose the zip file. You see what will be added before anything is saved, and importing again only adds what is new.</p>
      <label class="btn primary">Choose the zip file<input type="file" accept=".zip,application/zip" hidden data-do-change="import"></label><div id="import"></div></section>
    <section class="panel"><h2>✨ Fill in missing details</h2><p>${left ? `${plural(left, 'book')} ${left === 1 ? 'has' : 'have'} not been looked up yet. The lookup finds covers, authors, characters and more. It never changes what you typed.` : 'Every book has been looked up.'} ${bulk ? '' : 'Keep the page open while it works. You can stop and go on later.'}</p>
      <div id="bulk">${bulk ?? (left ? `<button class="btn primary" data-do="bulk">Fill in all ${left}</button>` : '')}
      ${!bulk && bare ? `<p>${plural(bare, 'book')} ${bare === 1 ? 'was' : 'were'} looked up but ${bare === 1 ? 'has' : 'have'} no cover.</p><button class="btn" data-do="bulk-covers">Search again for ${bare === 1 ? 'it' : 'them'}</button>` : ''}</div></section>
    <section class="panel"><h2>📱 iPhone Shortcuts</h2><p>A key lets a Shortcut add books for you.</p><div id="keys"></div><button class="btn primary" data-do="new-key">New key</button></section>
    <section class="panel"><h2>🎨 Look</h2><select data-do-change="theme" aria-label="Look">${themes.map(([v, l]) => `<option value="${v}" ${v === theme ? 'selected' : ''}>${l}</option>`).join('')}</select></section>
    <section class="panel"><h2>💾 Backup</h2><p>Saves everything except pictures in one file.</p><button class="btn" data-do="backup">Download a backup</button></section>
    <section class="panel"><h2>Account</h2><p>${esc(email)}</p><button class="btn" data-do="sign-out">Sign out</button></section>`;
}
