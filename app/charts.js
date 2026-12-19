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

/** Columns split by language. `groups` is [{ label, name, reads }]: a short label for the axis and the full name. */
export function languageColumns(title, groups) {
  const counted = groups.map((g) => ({ ...g, parts: LANGUAGE_SERIES.map(([name]) => g.reads.filter(({ book }) => seriesOf(book.language) === name).length) }));
  const used = LANGUAGE_SERIES.map((s, i) => [...s, i]).filter(([, , i]) => counted.some((g) => g.parts[i]));
  const top = Math.max(1, ...counted.map((g) => g.reads.length));
  const column = (g) => {
    const tip = [g.name, ...used.filter(([, , i]) => g.parts[i]).map(([name, , i]) => `${name}: ${g.parts[i]}`)].join('\n');
    const parts = used.filter(([, , i]) => g.parts[i]).map(([, color, i]) => `<i class="${color}" style="flex-grow:${g.parts[i]}"></i>`).reverse().join('');
    return `<div class="col" tabindex="0" data-tip="${esc(tip)}"><b>${g.reads.length || ''}</b><div class="stack" style="height:${(g.reads.length / top) * 100}%">${parts}</div></div>`;
  };
  const legend = used.length > 1 ? `<div class="legend">${used.map(([name, color]) => `<span><i class="${color}"></i>${esc(name)}</span>`).join('')}</div>` : '';
  return figure(title, `${legend}
    <div class="cols">${counted.map(column).join('')}</div>
    <div class="axis">${counted.map((g) => `<span>${esc(g.label)}</span>`).join('')}</div>
    ${table(['', ...used.map(([name]) => name), 'Total'], counted.map((g) => [g.name, ...used.map(([, , i]) => g.parts[i]), g.reads.length]))}`);
}

/** Horizontal bars, longest first. `rows` is [[name, count]]; `href` makes the names links. */
export function bars(title, rows, { href, unit = 'books' } = {}) {
  if (!rows.length) return '';
  const top = Math.max(...rows.map(([, n]) => n));
  return figure(title, `<div class="bars">${rows.map(([name, n]) => `
    <div class="bar" data-tip="${esc(`${name}\n${n} ${unit}`)}">
      <span>${href ? `<a href="${esc(href(name))}">${esc(name)}</a>` : esc(name)}</span>
      <div><i class="c2" style="width:${(n / top) * 100}%"></i></div><b>${n}</b>
    </div>`).join('')}</div>`);
}

/** Simple columns in one color. `rows` is [[label, count]]. */
export function columns(title, rows, unit = 'books') {
  const top = Math.max(1, ...rows.map(([, n]) => n));
  return figure(title, `
    <div class="cols">${rows.map(([label, n]) => `<div class="col" tabindex="0" data-tip="${esc(`${label}\n${n} ${unit}`)}"><b>${n || ''}</b><div class="stack" style="height:${(n / top) * 100}%">${n ? '<i class="c2" style="flex-grow:1"></i>' : ''}</div></div>`).join('')}</div>
    <div class="axis">${rows.map(([label]) => `<span>${esc(label)}</span>`).join('')}</div>
    ${table(['', unit], rows)}`);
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
