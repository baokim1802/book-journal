import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { readNotionExport } from '../app/notion-import.js';
import { byFinishDate, calendarMonth, daysBetween, finishedReads, goalPace, lastFinished, median, pickOfTheDay, sameStories, tally, timesRead, yearOf } from '../app/stats.js';
import { createClient } from '../app/supa.js';
import { readZip } from '../app/zip.js';
import { PEOPLE, PUBLISHABLE_KEY, memoryStorage, startSupabase } from './local-supabase.js';

const nothing = () => ({ series: new Map(), books: new Map(), quotes: new Map(), characters: new Map() });
const id = (n) => String(n).padStart(32, '0');
const page = (path, n, text) => ({ name: `Reading Journal/${path} ${id(n)}.md`, bytes: async () => new TextEncoder().encode(text) });
const link = (folder, n) => `Some title (../${folder}/Some%20title%20${id(n)}.md)`;

const SAMPLE = [
  page('Library/Một', 1, `# Một \n\nStatus: Finished\nDates: January 31, 2024 → March 2, 2024\nAuthor: A, B\nRating: 7.25\nSeries: ${link('Series', 20)}\n\nMy thoughts: good\n![p.jpg](M%E1%BB%99t/p.jpg)\n![q.jpg](M%E1%BB%99t/q.jpg)`),
  page('Library/One', 2, '# One\n\nStatus: Finished\nDates: May 4, 2023'),
  page('Library/Now', 3, '# Now\n\nStatus: Reading\nDates: December 17, 2026'),
  page('Library/Later', 4, '# Later\n\nStatus: To be Read'),
  page('Library/Later', 5, '# Later\n\nStatus: To be Read'),
  page('Library/Dated', 6, '# Dated\n\nStatus: To be Read\nDates: May 4, 2023'),
  { name: 'Reading Journal/Library/Một/p.jpg', bytes: async () => new Uint8Array(1) },
  page('Series/S', 20, '# S\n\nTotal: 3'),
  page('Multi-Language Reads/M', 30, `# M\n\nTitles: ${link('Library', 1)}, ${link('Library', 2)}\nOriginal Language: French`),
  page('Repeat Reads/R', 31, `# R\n\nTitles: ${link('Library', 2)}`),
  page('Quotes/Q', 40, `# Q: said\n\nMy Library: ${link('Library', 1)}\nCharacter: Babu `),
  page('Favorite Characters/C', 50, `# C\n\nBook: ${link('Library', 1)}`),
];

test('reads every part of an export', async () => {
  const { data, photos, warnings } = await readNotionExport(SAMPLE, nothing());
  const [mot, one] = data.books;
  assert.deepEqual([mot.title, mot.authors, mot.rating, mot.series_id, mot.notes], ['Một', ['A', 'B'], 7.25, data.series[0].id, 'My thoughts: good']);
  assert.equal(data.books.length, 5);
  assert.ok(mot.work_id && mot.work_id === one.work_id);
  assert.deepEqual([one.original_language, one.read_before, mot.read_before], ['French', true, false]);
  assert.deepEqual(data.reads.map((r) => [r.started_on, r.finished_on]), [['2024-01-31', '2024-03-02'], [null, '2023-05-04'], ['2026-12-17', null]]);
  assert.deepEqual([data.quotes[0].quote, data.quotes[0].character_name, data.quotes[0].book_id], ['Q: said', 'Babu', mot.id]);
  assert.equal(data.characters[0].book_id, mot.id);
  assert.equal(photos.length, 1);
  assert.equal(warnings.length, 3); // the missing picture, the twin and the to-read book with a date
});

test('refuses files that are not a Reading Journal export', async () => {
  await assert.rejects(readZip(new ArrayBuffer(40)), /not a zip/);
  await assert.rejects(readNotionExport([], nothing()), /no books/);
});

test('counts', () => {
  const book = { status: 'finished', reads: [{ started_on: '2026-02-27', finished_on: '2026-03-02' }, { started_on: null, finished_on: '2025-01-01' }] };
  assert.equal(daysBetween('2026-02-27', '2026-03-02'), 4);
  assert.deepEqual(finishedReads([book]).map((x) => yearOf(x.read.finished_on)), [2026, 2025]);
  assert.deepEqual(tally(['b', 'a', 'b']), [['b', 2], ['a', 1]]);
  assert.equal(goalPace(10, 12, 2026, '2026-12-31'), -2);
  assert.equal(goalPace(1, 12, 2026, '2026-01-02'), 1);
  const march = calendarMonth([book], 2026, 3, '2026-12-18');
  assert.deepEqual([march.weekday, march.days.length, march.days[0].reading.length, march.days[1].finished.length, march.days[2].reading.length], [0, 31, 1, 1, 0]);
  assert.equal(calendarMonth([], 2024, 2, '2026-12-18').days.length, 29);
  assert.equal(pickOfTheDay([], '2026-12-18'), null);
  assert.deepEqual([lastFinished(book), lastFinished({ reads: [] })], ['2026-03-02', '']);
  assert.deepEqual([timesRead(book), timesRead({ reads: [{ finished_on: null }], read_before: true })], [2, 1]);
  assert.deepEqual(sameStories([{ id: 1, work_id: 'a' }, { id: 2, work_id: null }, { id: 3, work_id: 'a' }, { id: 4, work_id: 'b' }]).map((l) => l.map((b) => b.id)), [[1, 3]]);
});

// Your own export, when it is on this computer.
const DIR = new URL('../notion_export/', import.meta.url);
const zip = existsSync(DIR) && readdirSync(DIR).find((f) => f.endsWith('.zip'));
let supa;
before(async () => { if (zip) supa = await startSupabase(); });
after(() => supa?.stop());

test('imports your real export, once', { skip: !zip && 'no export in notion_export/' }, async () => {
  const buffer = readFileSync(new URL(zip, DIR));
  const files = await readZip(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length));
  const first = await readNotionExport(files, nothing());
  console.log(Object.entries(first.data).map(([k, v]) => `${k} ${v.length}`).join(', '), '| photos', first.photos.length, '\n', first.warnings.join('\n '));
  const me = createClient({ url: supa.url, publishableKey: PUBLISHABLE_KEY, storage: memoryStorage() });
  await me.signIn(PEOPLE[0].email, PEOPLE[0].password);
  await me.rpc('book_import', { p_data: first.data });

  const tables = { series: 'book_series', books: 'book_books', quotes: 'book_quotes', characters: 'book_characters' };
  const known = {};
  for (const [kind, table] of Object.entries(tables)) {
    const rows = await me.select(table, 'select=*&order=id');
    assert.equal(rows.length, first.data[kind].length, kind);
    known[kind] = new Map(rows.map((r) => [r.notion_id, r.id]));
  }
  assert.ok(first.data.quotes.every((q) => q.book_id) && first.data.characters.every((c) => c.book_id), 'every quote and character found its book');
  console.log(supa.sql(`select extract(year from finished_on), count(*), count(*) filter (where b.language = 'English') from book_reads r join book_books b on b.id = r.book_id where finished_on is not null group by 1 order by 1`));
  const again = await readNotionExport(files, known);
  assert.deepEqual(Object.values(again.data).map((v) => v.length), [0, 0, 0, 0, 0]);
});

test('the days of a typical book are the middle number', () => {
  assert.equal(median([]), null);
  assert.equal(median([4]), 4);
  assert.equal(median([547, 7, 2]), 7);
  assert.equal(median([10, 2, 4, 100]), 7);
});

test('quotes follow the day their book was finished, newest first', () => {
  const of = (id, ...days) => ({ id, title: `Book ${id}`, reads: days.map((finished_on) => ({ finished_on })) });
  const [old, recent, again, open, sameDay] = [of('a', '2024-01-01'), of('b', '2026-05-05'), of('c', null, '2026-07-07', '2020-01-01'), of('d', null), of('e', '2026-05-05')];
  const quotes = [['none', null], ['old', old], ['recent 1', recent], ['open', open], ['same day', sameDay], ['again', again], ['recent 2', recent]].map(([quote, book]) => ({ quote, book }));
  assert.deepEqual(quotes.sort(byFinishDate).map((q) => q.quote), ['again', 'recent 1', 'recent 2', 'same day', 'old', 'open', 'none']);
  assert.deepEqual([].sort(byFinishDate), []);
});
