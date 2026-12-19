// Charts drawn with plain HTML. Every chart has a table with the same numbers under it.
import { LANGUAGE } from './rules.js';
import { esc } from './ui.js';

const OTHER = 'Other';
/** Each language keeps its color on every chart. */
const LANGUAGE_SERIES = [[LANGUAGE.VIETNAMESE, 'c1'], [LANGUAGE.ENGLISH, 'c2'], [OTHER, 'c3']];
const seriesOf = (language) => (LANGUAGE_SERIES.some(([name]) => name === language) ? language : OTHER);

const table = (head, rows) => `<details class="numbers"><summary>Show as a table</summary><table>
  <thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;

const figure = (title, body) => `<figure class="chart"><figcaption>${esc(title)}</figcaption>${body}</figure>`;

/** A chart split by language, with a legend and a table. `groups` is [{ label, name, reads }]: a short label for the axis and the full name. `column` draws what stands above one label. */
function languageFigure(title, groups, look, column) {
  const counted = groups.map((g) => ({ ...g, parts: LANGUAGE_SERIES.map(([name, color]) => ({ name, color, reads: g.reads.filter(({ book }) => seriesOf(book.language) === name) })) }));
  const used = LANGUAGE_SERIES.filter((_, i) => counted.some((g) => g.parts[i].reads.length));
  const most = Math.max(1, ...counted.map((g) => g.reads.length));
  const legend = used.length > 1 ? `<div class="legend">${used.map(([name, color]) => `<span><i class="${color}"></i>${esc(name)}</span>`).join('')}</div>` : '';
  return figure(title, `${legend}
    <div class="cols ${look}" style="--most:${most}">${counted.map((g) => column(g, most)).join('')}</div>
    <div class="axis">${counted.map((g) => `<span>${esc(g.label)}</span>`).join('')}</div>
    ${table(['', ...used.map(([name]) => name), 'Total'], counted.map((g) => [g.name, ...used.map(([name]) => g.parts.find((p) => p.name === name).reads.length), g.reads.length]))}`);
}

/** Columns split by language. */
export const languageColumns = (title, groups) => languageFigure(title, groups, '', (g, most) => {
  const parts = g.parts.filter((p) => p.reads.length);
  const tip = [g.name, ...parts.map((p) => `${p.name}: ${p.reads.length}`)].join('\n');
  return `<div class="col" tabindex="0" data-tip="${esc(tip)}"><b>${g.reads.length || ''}</b><div class="stack" style="height:${(g.reads.length / most) * 100}%">${parts.map((p) => `<i class="${p.color}" style="flex-grow:${p.reads.length}"></i>`).reverse().join('')}</div></div>`;
});

const BOW = '<svg viewBox="0 0 40 24" aria-hidden="true"><path d="M20 17C12 4 2 3 3 11s10 9 17 6z"/><path d="M20 17C28 4 38 3 37 11s-10 9-17 6z"/><path d="M19 17l-8 7h4l6-6zM21 17l8 7h-4l-6-6z"/><rect x="16.5" y="13" width="7" height="7" rx="2.5"/></svg>';
/** The ribbon around a pile with a flower under its bow. Without books the flower lies on the shelf, and a month that is still to come has none. */
function ribbon({ reads, flower, toCome }) {
  if (reads.length) return `<span class="sprig">${flower}</span><span class="ribbon">${BOW}</span>`;
  return toCome ? '' : `<span class="sprig fallen">${flower}</span>`;
}

const longestWord = (text) => Math.max(...text.split(/\s+/).map((word) => word.length));

/** A pile of books for every group: one small book for each one you finished, which opens its page. */
export const bookPiles = (title, groups) => languageFigure(title, groups, 'piles', (g) => `<div class="col" style="--count:${g.reads.length}"><b>${g.reads.length || ''}</b>${g.parts.flatMap((p) => p.reads.map(({ book }) => `<a class="lying ${p.color}" href="#/book/${book.id}" data-tip="${esc(book.title)}" aria-label="${esc(book.title)}"><span style="--letters:${longestWord(book.title)}">${esc(book.title.replace(/\s+/g, ' '))}</span></a>`)).reverse().join('')}${ribbon(g)}</div>`);

/** Horizontal bars, longest first. `rows` is [[name, count]]; `href` makes the names links. */
export function bars(title, rows, { href, unit = 'books' } = {}) {
  if (!rows.length) return '';
  const top = Math.max(...rows.map(([, n]) => n));
  return figure(title, `<div class="bars">${rows.map(([name, n]) => `
    <div class="bar" data-tip="${esc(`${name}\n${n} ${unit}`)}">
      <span>${href ? `<a href="${esc(href(name))}">${esc(name)}</a>` : esc(name)}</span><b>${n}</b>
      <i class="c2" style="width:${(n / top) * 100}%"></i>
    </div>`).join('')}</div>`);
}

/** Simple columns in one color. `rows` is [[label, count]]. */
export function columns(title, rows, { hint = '', unit = 'books' } = {}) {
  const top = Math.max(1, ...rows.map(([, n]) => n));
  return figure(title, `
    <div class="cols">${rows.map(([label, n]) => `<div class="col" tabindex="0" data-tip="${esc(`${label}\n${n} ${unit}`)}"><b>${n || ''}</b><div class="stack" style="height:${(n / top) * 100}%">${n ? '<i class="c2" style="flex-grow:1"></i>' : ''}</div></div>`).join('')}</div>
    <div class="axis">${rows.map(([label]) => `<span>${esc(label)}</span>`).join('')}</div>
    ${hint ? `<small>${esc(hint)}</small>` : ''}${table(['', unit], rows)}`);
}

/** Shows a small box with the numbers when you point at, tap or focus a mark. */
export function watchTips() {
  const tip = document.getElementById('tip');
  const show = (e) => {
    const mark = e.target.closest?.('[data-tip]');
    tip.hidden = !mark;
    if (!mark) return;
    tip.textContent = mark.dataset.tip;
    const box = mark.getBoundingClientRect();
    const left = box.left + box.width / 2 - tip.offsetWidth / 2;
    tip.style.left = `${Math.max(8, Math.min(left, innerWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${Math.max(8, box.top - tip.offsetHeight - 6)}px`;
  };
  document.addEventListener('pointerover', show);
  document.addEventListener('focusin', show);
  document.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true, capture: true });
}
