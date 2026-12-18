// Small building blocks shared by all pages.
import { STATUS, STATUS_LABEL } from './rules.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Text to search in: no capitals and no accents, so "dao mo" finds "Đạo Mộ". */
export const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

export const showDay = (day, options = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
export const monthName = (month, style = 'long') => showDay(`2000-${String(month).padStart(2, '0')}-01`, { month: style });
export const MONTH_EMOJI = ['❄️', '💌', '🌸', '🌷', '🌿', '☀️', '🏖️', '🌻', '🍁', '🎃', '🍂', '🎄'];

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

/** A cover picture, or a drawn cover with the title while there is none. */
export function cover(book, size = '') {
  if (book.cover_url) return `<span class="cover ${size}"><img src="${esc(book.cover_url)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
  const shade = [...book.title].reduce((n, c) => n + c.codePointAt(0), 0) % 6;
  return `<span class="cover drawn shade${shade} ${size}"><b>${esc(book.title)}</b><i>${esc(book.authors[0] ?? '')}</i></span>`;
}

export const rating = (book) => (book.rating === null ? '' : `<span class="rating" title="Your rating out of 10">★ ${book.rating}</span>`);

export const bookLink = (book, inner, cls = '') => `<a class="${cls}" href="#/book/${book.id}">${inner}</a>`;

export const card = (book, note = '') => bookLink(book, `
  ${cover(book)}
  <strong>${esc(book.title)}</strong>
  <small>${esc(book.authors.join(', '))}</small>
  <small class="line">${rating(book)}${book.favorite ? '<span title="Favorite">❤️</span>' : ''}${note ? `<span>${esc(note)}</span>` : ''}</small>`, 'card');

export const grid = (books, note = () => '') => `<div class="grid">${books.map((b) => card(b, note(b))).join('')}</div>`;

export const empty = (emoji, text) => `<p class="empty"><span>${emoji}</span>${text}</p>`;

export const chips = (items, href) => items.map((x) => (href ? `<a class="chip" href="${esc(href(x))}">${esc(x)}</a>` : `<span class="chip">${esc(x)}</span>`)).join('');

// ---------- form fields ----------

/** A labelled field. Required ones get a red star after the title. */
export function field(label, name, { value = '', type = 'text', required = false, attrs = '', hint = '' } = {}) {
  const star = required ? ' <span class="star" aria-hidden="true">*</span>' : '';
  const shared = `id="f-${name}" name="${name}" ${required ? 'required' : ''} ${attrs}`;
  const input = type === 'textarea' ? `<textarea ${shared} rows="4">${esc(value)}</textarea>` : `<input type="${type}" ${shared} value="${esc(value)}">`;
  return `<div class="field"><label for="f-${name}">${esc(label)}${star}</label>${input}${hint ? `<small>${hint}</small>` : ''}</div>`;
}

export function select(label, name, options, value = '', { required = false } = {}) {
  const star = required ? ' <span class="star" aria-hidden="true">*</span>' : '';
  const items = options.map(([v, text]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(text)}</option>`).join('');
  return `<div class="field"><label for="f-${name}">${esc(label)}${star}</label><select id="f-${name}" name="${name}" ${required ? 'required' : ''}>${items}</select></div>`;
}

export const suggestions = (id, items) => `<datalist id="${id}">${items.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;

export const SHELVES = [STATUS.READING, STATUS.TBR, STATUS.FINISHED, STATUS.STOPPED].map((s) => [s, STATUS_LABEL[s]]);

/** "a, b" -> ['a', 'b'] */
export const splitList = (text) => [...new Set(text.split(',').map((x) => x.trim()).filter(Boolean))];
