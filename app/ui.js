// Small building blocks shared by all pages.
import { favoritesTitle } from './data.js';
import { STATUS, STATUS_LABEL } from './rules.js';
import { daysBetween, lastFinished, timesRead, today } from './stats.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Text to search in: no capitals and no accents, so "dao mo" finds "Đạo Mộ". */
export const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

export const showDay = (day, options = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
export const monthName = (month, style = 'long') => showDay(`2000-${String(month).padStart(2, '0')}-01`, { month: style });
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const link = (path, params) => `#/${path}?${new URLSearchParams(params)}`;

const TOAST_MS = 4000;
let toastTimer;
export function toast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = isError ? 'show err' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, TOAST_MS);
}

const sheet = () => document.getElementById('sheet');
export function openSheet(title, body) {
  sheet().innerHTML = `<header><h2>${esc(title)}</h2><button class="icon" data-do="close" aria-label="Close">✕</button></header>${body}`;
  if (!sheet().open) sheet().showModal();
  sheet().scrollTop = 0;
}
export const closeSheet = () => sheet().close();

/** Asks before something is deleted. Resolves to true or false. */
export function ask(question, yes) {
  const box = document.getElementById('ask');
  box.innerHTML = `<form method="dialog"><p>${esc(question)}</p><footer><button class="btn" value="">Keep it</button><button class="btn primary" value="yes">${esc(yes)}</button></footer></form>`;
  box.returnValue = '';
  box.showModal();
  return new Promise((resolve) => box.addEventListener('close', () => resolve(box.returnValue === 'yes'), { once: true }));
}

const SHADES = 6;
/** A cover picture, or a drawn cover with the title while there is none. */
/** One of the drawn cover colors, always the same one for the same text. */
export const shadeOf = (text) => `shade${[...text].reduce((n, c) => n + c.codePointAt(0), 0) % SHADES}`;
const loaded = new Set(); // addresses of the pictures that were on the screen before
/** A picture that fades in when it arrives. One you have seen already is there at once. */
export const picture = (url) => `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer" ${loaded.has(url) ? 'class="here" decoding="sync"' : 'loading="lazy"'}>`;
export function watchPictures() {
  document.addEventListener('load', ({ target }) => { // pictures do not pass this event on, so it is caught on the way down
    if (target.tagName !== 'IMG') return;
    loaded.add(target.getAttribute('src'));
    target.classList.add('here');
  }, true);
  document.addEventListener('error', ({ target }) => target.classList?.add('missing'), true);
}
export const cover = (book) => (book.cover_url ? `<span class="cover">${picture(book.cover_url)}</span>` : `<span class="cover drawn ${shadeOf(book.title)}"><b>${esc(book.title)}</b><i>${esc(book.authors[0] ?? '')}</i></span>`);
/** A book turned a little to the side, so you see its cover and its spine. `extra` is more HTML that moves with the book. */
export const volume = (book, extra = '') => `<span class="vol">${cover(book)}<span class="spine ${shadeOf(book.title)}">${book.cover_url ? picture(book.cover_url) : ''}</span>${extra}</span>`;

export const bookLink = (book, inner, cls = '') => `<a class="${cls}" href="#/book/${book.id}">${inner}</a>`;

/** When you read it: the finish date, the day you are on, or the shelf it waits on. */
function whenRead(book) {
  const open = book.reads.find((r) => !r.finished_on);
  if (book.status === STATUS.READING && open) return `Reading, day ${daysBetween(open.started_on, today())}`;
  if (book.status !== STATUS.FINISHED || !lastFinished(book)) return STATUS_LABEL[book.status];
  const times = timesRead(book);
  return showDay(lastFinished(book)) + (times > 1 ? `, read ${times} times` : '');
}

export const heart = () => `<i class="heart" role="img" aria-label="${esc(favoritesTitle())}"></i>`;
/** Hearts that float up behind a book in your favorites list: small ones far away and larger ones in front. */
const floatingHearts = '<span class="hearts" aria-hidden="true"><i></i><i></i></span>';
export const cornerHearts = '<span class="corner-hearts" aria-hidden="true"><i></i><i></i><i></i></span>';
/** The envelope your favorites come out of. The back and the flap are behind the books, the pocket is in front of them. */
export const envelope = `<div class="envelope" aria-hidden="true">
  <svg class="inside" viewBox="0 0 200 124"><rect x="1" y="1" width="198" height="122" rx="9"/></svg>
  <svg class="flap" viewBox="0 0 200 84"><path d="M3 84 90 7q10-8 20 0l87 77z"/></svg>
  <svg class="pocket" viewBox="0 0 200 124"><path d="M1 8q0-8 7-3l82 54q10 7 20 0l82-54q7-5 7 3v106q0 9-9 9H10q-9 0-9-9z"/><path class="fold" d="M5 120 78 52M195 120l-73-68"/></svg>
  <i class="seal"></i></div>`;

/** A book with its details next to the cover. `note` is an extra first line; `when` replaces the reading date. */
export const card = (book, note = '', when = whenRead(book)) => bookLink(book, `${book.favorite ? floatingHearts + volume(book, cornerHearts) : volume(book)}<span class="info">
  ${note ? `<small class="note">${esc(note)}</small>` : ''}<strong>${esc(book.title)}${book.favorite ? heart() : ''}</strong><small>${esc(book.authors.join(', '))}</small>
  <small class="when">${book.rating === null ? '' : `<b>★ ${book.rating}</b>`}<span>${esc(when)}</span></small>
  <small class="who">${esc(book.main_characters.join(', '))}</small></span>`, book.favorite ? 'card favorite' : 'card');

const ARROW = { BACK: 'M10 2 4 8l6 6', ON: 'm6 2 6 6-6 6', FIRST: 'M8 2 2 8l6 6M14 2 8 8l6 6', LAST: 'm2 2 6 6-6 6m6-12 6 6-6 6' };
/** A round < or > button that sets `name` in the address to `value`. */
const turnButton = (way, path, name, value, label, enabled) => `<button class="arrow" data-do="set" data-way="${way}" data-name="${name}" data-value="${value}" aria-label="${label}" title="${label}" ${enabled ? '' : 'disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg></button>`;
export const arrow = (name, value, label, enabled = true, next = false) => turnButton(next ? 'next' : 'back', next ? ARROW.ON : ARROW.BACK, name, value, label, enabled);
/** << and >>, to the first or the last one. */
export const jump = (name, value, label, enabled, last = false) => turnButton(last ? 'last' : 'first', last ? ARROW.LAST : ARROW.FIRST, name, value, label, enabled);

export const empty = (text) => `<p class="empty">${text}</p>`;

export const chips = (items, href) => items.map((x) => (href ? `<a class="chip" href="${esc(href(x))}">${esc(x)}</a>` : `<span class="chip">${esc(x)}</span>`)).join('');

// ---------- form fields ----------

/** A labelled field. Required ones get a red star after the title. */
export function field(label, name, { value = '', type = 'text', required = false, attrs = '', hint = '' } = {}) {
  const star = required ? ' <span class="star" aria-hidden="true">*</span>' : '';
  const shared = `id="f-${name}" name="${name}" ${required ? 'required' : ''} ${attrs}`;
  const input = type === 'textarea' ? `<textarea ${shared} rows="4">${esc(value)}</textarea>` : `<input type="${type}" ${shared} value="${esc(value)}">`;
  return `<div class="field"><label for="f-${name}">${esc(label)}${star}</label>${input}${hint ? `<small>${hint}</small>` : ''}</div>`;
}

export function select(label, name, options, value = '', { required = false, attrs = '' } = {}) {
  const star = required ? ' <span class="star" aria-hidden="true">*</span>' : '';
  const items = options.map(([v, text]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(text)}</option>`).join('');
  return `<div class="field"><label for="f-${name}">${esc(label)}${star}</label><select id="f-${name}" name="${name}" ${required ? 'required' : ''} ${attrs}>${items}</select></div>`;
}

/** Round buttons to choose one of a few values. */
export const choice = (label, name, options, value = '', attrs = '') => `<fieldset class="field"><legend>${esc(label)}</legend><div class="row">${options.map(([v, text]) => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}" ${v === value ? 'checked' : ''} ${attrs}>${esc(text)}</label>`).join('')}</div></fieldset>`;

export const suggestions = (id, items) => `<datalist id="${id}">${items.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;

export const SHELVES = [STATUS.READING, STATUS.TBR, STATUS.FINISHED, STATUS.STOPPED].map((s) => [s, STATUS_LABEL[s]]);

/** "a, b" -> ['a', 'b'] */
export const splitList = (text) => [...new Set(text.split(',').map((x) => x.trim()).filter(Boolean))];
