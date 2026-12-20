import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createClient } from '../app/supa.js';
import { KEY_HEADER, LOOKUP, STATUS, lookupPatch, sha256Hex, titleCase } from '../supabase/functions/_shared/rules.js';
import { createDb } from '../supabase/functions/book-api/db.js';
import { createHandler } from '../supabase/functions/book-api/handler.js';
import { isPublicUrl, sharedImage } from '../supabase/functions/book-api/lookup.js';
import { PEOPLE, PUBLISHABLE_KEY, SECRET_KEY, memoryStorage, startSupabase } from './local-supabase.js';

const KEY = 'bk_test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let supa, me, other, work, details, coverNumber, asked, brokenStorage;

const claude = { beta: { messages: { create: async (req) => {
  asked.push(req);
  const tool = req.tools.at(-1).name;
  if (details instanceof Error) throw details;
  const input = tool === 'save_book' ? details : { number: coverNumber };
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: tool, input }] };
} } } };

// Websites the lookup opens. Everything else goes to the local Supabase.
const fetchUrl = async (url, options) => {
  if (url === 'https://shop.example.com/book') return new Response('<meta content="/cover.png?a=1&amp;b=2" property="og:image">');
  if (url === 'https://shop.example.com/cover.png?a=1&b=2' || url.startsWith('https://covers.openlibrary.org/')) return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  if (url.startsWith('https://openlibrary.org/')) return Response.json({ docs: [{ cover_i: 7, title: 'Another book', number_of_pages_median: 999 }, { title: 'no PAGES', number_of_pages_median: 475 }] });
  if (brokenStorage && url.includes('/storage/')) return Response.json({ message: 'storage is full' }, { status: 500 });
  if (url.startsWith('http://localhost')) return fetch(url, options);
  return new Response('', { status: 404 });
};

const FOUND = {
  found: true, authors: ['Nam Phái Tam Thúc'], language: 'Tiếng Việt', genres: ['Trộm mộ'], mainCharacters: ['Ngô Tà'], pages: 400, releaseYear: 2006,
  originalLanguage: 'Chinese', originalTitle: '盗墓笔记', seriesName: 'đạo mộ bút ký', seriesNumber: 1, description: 'Một chuyến phiêu lưu.', pageUrls: ['https://shop.example.com/book', 'http://10.0.0.1/x'],
};

async function shortcut(body, key = KEY) {
  const res = await fetch(`${supa.url}/functions/v1/book-api`, { method: 'POST', headers: { [KEY_HEADER]: key }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  await Promise.all(work);
  return { status: res.status, ...(await res.json()) };
}
const signIn = async (p) => { const c = createClient({ url: supa.url, publishableKey: PUBLISHABLE_KEY, storage: memoryStorage() }); await c.signIn(p.email, p.password); return c; };
const book = async (title) => (await me.select('book_books', `select=*,book_reads(*)&title=eq.${encodeURIComponent(title)}&order=id`))[0];

before(async () => {
  supa = await startSupabase();
  work = []; asked = []; details = { ...FOUND, found: false }; coverNumber = 1;
  supa.setHandler(createHandler({ db: createDb({ url: supa.url, secretKey: SECRET_KEY, fetchUrl }), claude, fetchUrl, runInBackground: (w) => work.push(w) }));
  [me, other] = await Promise.all(PEOPLE.map(signIn));
  await me.insert('book_api_keys', { name: 'iPhone', key_hash: await sha256Hex(KEY), timezone: 'Asia/Ho_Chi_Minh' });
});
after(() => supa?.stop());

test('a shortcut adds a book, then moves it along the shelves', async () => {
  const added = await shortcut({ title: ' Little Women ', status: 'To Read' });
  assert.equal(added.result, 'added');
  assert.equal((await book('Little Women')).status, STATUS.TBR);
  const moved = await shortcut({ title: 'little women', status: 'reading', date: '2026-12-01' });
  assert.equal(moved.result, 'moved');
  assert.match(moved.message, /Moved "Little Women" to Reading/);
  assert.equal((await shortcut({ title: 'Little Women' })).result, 'unchanged');
  await shortcut({ title: 'Little Women', status: 'finished', date: '2026-12-10', rating: '8,5' });
  const b = await book('Little Women');
  assert.equal(b.rating, 8.5);
  assert.deepEqual(b.book_reads.map((r) => [r.started_on, r.finished_on]), [['2026-12-01', '2026-12-10']]);
  await shortcut({ title: 'Little Women', status: 'reading', date: '2026-12-15' });
  assert.equal((await book('Little Women')).book_reads.length, 2, 'reading it again keeps the first read');
});

test('a new title gets its capitals; a book already there keeps its own', async () => {
  assert.equal((await shortcut({ title: 'Animal farm' })).title, 'Animal Farm');
  await me.rpc('book_add', { p_user: me.user.id, p_title: 'Atomic habits', p_authors: [], p_status: STATUS.TBR, p_day: '2026-12-18' });
  const again = await shortcut({ title: 'atomic Habits', status: 'reading' });
  assert.deepEqual([again.title, again.result], ['Atomic habits', 'moved']);
  for (const [typed, expected] of [
    ['the lord of the rings', 'The Lord of the Rings'],
    ["can't hurt me", "Can't Hurt Me"],
    ['sometimes i lie', 'Sometimes I Lie'],
    ['sapiens: a brief history of humankind', 'Sapiens: A Brief History of Humankind'],
    ['the world we live in', 'The World We Live In'],
    ['trường an mười hai canh giờ', 'Trường An Mười Hai Canh Giờ'],
    ['đại phụng đả canh nhân', 'Đại Phụng Đả Canh Nhân'],
    ['đại phụng'.normalize('NFD'), 'Đại Phụng'.normalize('NFD')],
    ['iPhone and the 1st DNA', 'iPhone and the 1st DNA'],
    ["'salem's lot", "'Salem's Lot"],
    ['1984', '1984'],
    ['', ''],
  ]) assert.equal(titleCase(typed), expected);
});

test('Finish Book lists the last three books you started, and never adds one', async () => {
  for (const [title, date] of [['Read A', '2027-01-01'], ['Read B', '2027-01-04'], ['Read C', '2027-01-02'], ['Read D', '2027-01-03']]) await shortcut({ title, status: 'reading', date });
  await other.rpc('book_add', { p_user: other.user.id, p_title: 'Not Mine', p_authors: [], p_status: STATUS.READING, p_day: '2027-02-01' });
  assert.deepEqual((await shortcut({ list: 'reading' })).books, ['Read B', 'Read D', 'Read C']);
  assert.equal((await shortcut({ title: 'Read B', status: 'finished', date: '2027-01-09', rating: '9' })).result, 'moved');
  assert.deepEqual((await shortcut({ list: 'reading' })).books, ['Read D', 'Read C', 'Read A']);
  assert.equal((await shortcut({ title: 'Read B', status: 'finished', date: '2027-01-09' })).result, 'unchanged');
  for (const title of ['Raed D', 'Not Mine']) {
    const r = await shortcut({ title, status: 'finished' });
    assert.equal(r.status, 404);
    assert.match(r.message, /not in your journal/);
    assert.equal(await book(title), undefined);
  }
  assert.equal((await shortcut({ title: 'Read D', author: 'Someone', status: 'finished', date: '2027-01-09' })).result, 'moved', 'a book without an author still matches');
  assert.equal((await shortcut({ list: 'finished' })).status, 400);
  assert.equal((await shortcut({ list: 'reading' }, 'bk_wrong')).status, 401);
  await other.remove('book_books', `user_id=eq.${other.user.id}`);
});

test('a shortcut uses the day in its own time zone', async () => {
  await shortcut({ title: 'Timezone', status: 'reading' });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  assert.equal((await book('Timezone')).book_reads[0].started_on, today);
});

test('same title by another author is another book; two taps add it once', async () => {
  await shortcut({ title: 'The Host', author: 'Stephenie Meyer' });
  assert.equal((await shortcut({ title: 'The Host', author: 'Someone Else' })).result, 'added');
  const both = await Promise.all([1, 2].map(() => shortcut({ title: 'Double Tap' })));
  assert.deepEqual(both.map((r) => r.result).sort(), ['added', 'unchanged']);
});

test('bad requests get a clear answer', async () => {
  assert.equal((await shortcut({ title: 'x' }, 'bk_wrong')).status, 401);
  for (const bad of ['not json', {}, { title: '  ' }, { title: 'x', status: 'eaten' }, { title: 'x', rating: '11' }, { title: 'x', date: '2026-02-30' }, { title: 'x', format: 'scroll' }, { title: 'y'.repeat(301) }]) {
    assert.equal((await shortcut(bad)).status, 400, JSON.stringify(bad));
  }
  await shortcut({ title: 'Backwards', status: 'reading', date: '2026-05-05' });
  const r = await shortcut({ title: 'Backwards', status: 'finished', date: '2026-05-01' });
  assert.equal(r.status, 400);
  assert.match(r.message, /before the start date/);
  assert.equal((await book('Backwards')).status, STATUS.READING, 'nothing changed');
});

test('a lookup fills empty details, keeps yours and stores the cover', async () => {
  const series = await me.insert('book_series', { name: 'Đạo Mộ Bút Ký', total: 6 });
  const { id } = await me.rpc('book_add', { p_user: me.user.id, p_title: 'Đạo Mộ 1', p_authors: [], p_status: STATUS.TBR, p_day: '2026-12-18' });
  await me.update('book_books', `id=eq.${id}`, { genres: ['Mine'], pages: 123 });
  details = FOUND; asked = [];
  assert.equal((await me.invoke('book-api', { bookId: id })).status, LOOKUP.DONE);
  const b = await book('Đạo Mộ 1');
  assert.deepEqual([b.genres, b.pages, b.authors, b.main_characters, b.series_id, b.series_no], [['Mine'], 123, ['Nam Phái Tam Thúc'], ['Ngô Tà'], series.id, 1]);
  assert.equal(b.cover_options.length, 2);
  assert.match(b.cover_url, new RegExp(`/book-images/${me.user.id}/[\\w-]+\\.png$`));
  assert.equal((await fetch(b.cover_url)).status, 200);
  assert.equal(asked[1].messages[0].content.filter((c) => c.type === 'image').length, 2);
});

test('the number of pages and the number in the series are filled in', async () => {
  const [series] = await me.select('book_series', 'select=id&order=id');
  const add = (t, authors) => me.rpc('book_add', { p_user: me.user.id, p_title: t, p_authors: authors, p_status: STATUS.TBR, p_day: '2026-12-18' });
  details = { ...FOUND, authors: [], pages: null };
  const { id } = await add('No pages', ['Someone']);
  await me.update('book_books', `id=eq.${id}`, { series_id: series.id });
  await me.invoke('book-api', { bookId: id });
  const b = await book('No pages');
  assert.deepEqual([b.pages, b.series_id, b.series_no], [475, series.id, 1], 'pages from Open Library, for the same title only');
  const unknown = await add('No author', []);
  await me.invoke('book-api', { bookId: unknown.id });
  assert.equal((await book('No author')).pages, null, 'a title alone is not enough');
});

test('a cover can come from a link', async () => {
  const { id } = await book('Đạo Mộ 1');
  const before = (await book('Đạo Mộ 1')).cover_url;
  await me.invoke('book-api', { bookId: id, coverUrl: 'https://covers.openlibrary.org/b/id/9-L.jpg' });
  assert.notEqual((await book('Đạo Mộ 1')).cover_url, before);
  await assert.rejects(me.invoke('book-api', { bookId: id, coverUrl: 'https://shop.example.com/book' }), /not a picture/);
});

test('a lookup that finds nothing, finds no cover, or breaks says so', async () => {
  const add = (t) => me.rpc('book_add', { p_user: me.user.id, p_title: t, p_authors: [], p_status: STATUS.TBR, p_day: '2026-12-18' });
  const a = await add('Nothing'); details = { ...FOUND, found: false };
  assert.equal((await me.invoke('book-api', { bookId: a.id })).status, LOOKUP.NOT_FOUND);
  const b = await add('No cover'); details = FOUND; coverNumber = null;
  assert.equal((await me.invoke('book-api', { bookId: b.id })).status, LOOKUP.DONE);
  const bare = await book('No cover');
  assert.deepEqual([bare.cover_url, bare.pages, bare.cover_options.length], [null, 400, 2]);
  assert.match(bare.lookup_error, /not sure/);
  coverNumber = 1; brokenStorage = true;
  await me.invoke('book-api', { bookId: b.id });
  assert.match((await book('No cover')).lookup_error, /storage is full/);
  brokenStorage = false;
  await me.invoke('book-api', { bookId: b.id });
  const again = await book('No cover');
  assert.ok(again.cover_url && again.lookup_error === null, 'a second search adds the cover');
  const c = await add('Breaks'); details = new Error('credit balance is too low');
  assert.equal((await me.invoke('book-api', { bookId: c.id })).status, LOOKUP.FAILED);
  assert.match((await book('Breaks')).lookup_error, /credit balance/);
});

test('other people see and change nothing of yours', async () => {
  const mine = await book('Little Women');
  assert.deepEqual(await other.select('book_books', 'select=*&order=id'), []);
  await assert.rejects(other.update('book_books', `id=eq.${mine.id}`, { title: 'x' }), /deleted/);
  await assert.rejects(other.rpc('book_set_status', { p_book: mine.id, p_status: STATUS.TBR, p_day: '2026-12-18' }), /not in your library/);
  await assert.rejects(other.rpc('book_add', { p_user: me.user.id, p_title: 'Sneaky', p_authors: [], p_status: STATUS.TBR, p_day: '2026-12-18' }), /row-level security/);
  await assert.rejects(other.invoke('book-api', { bookId: mine.id }), /not in your library/);
  const res = await fetch(`${supa.url}/rest/v1/book_books`, { headers: { apikey: PUBLISHABLE_KEY } });
  assert.equal(res.status, 401, 'signed-out visitors');
});

test('the name of the journal is saved with the account', async () => {
  await me.setUserData({ book_journal_name: 'Trang' });
  await me.setUserData({ other_app: 1 });
  assert.deepEqual(me.user.data, { book_journal_name: 'Trang', other_app: 1 });
  assert.deepEqual((await signIn(PEOPLE[0])).user.data.book_journal_name, 'Trang');
  assert.deepEqual(other.user.data, {});
});

test('a book can be put in the favorites list and taken out', async () => {
  await shortcut({ title: 'Momo', status: 'reading' });
  const { id, favorite } = await book('Momo');
  assert.equal(favorite, false);
  const set = (person, marked, unmarked) => person.rpc('book_set_favorites', { p_with: marked, p_without: unmarked });
  await set(me, [id], []);
  assert.equal((await book('Momo')).favorite, true);
  await set(other, [], [id]);
  assert.equal((await book('Momo')).favorite, true, 'someone else cannot change it');
  await set(me, [], [id]);
  assert.equal((await book('Momo')).favorite, false);
});

test('editing dates moves the book to the right shelf', async () => {
  const { id } = await me.rpc('book_add', { p_user: me.user.id, p_title: 'Dates', p_authors: [], p_status: STATUS.READING, p_day: '2026-01-01' });
  const save = (read, from, to) => me.rpc('book_save_read', { p_read: read, p_book: id, p_started: from, p_finished: to });
  const [open] = (await book('Dates')).book_reads;
  await save(open.id, '2026-01-01', '2026-01-09');
  assert.equal((await book('Dates')).status, STATUS.FINISHED);
  await save(null, '2026-02-01', null);
  assert.equal((await book('Dates')).status, STATUS.READING);
  await assert.rejects(save(null, '2026-03-01', null), /one_open/);
  await assert.rejects(save(null, '2026-03-02', '2026-03-01'), /check/);
});

test('moving back to the to-read list removes the open read; stopping keeps it', async () => {
  const { id } = await me.rpc('book_add', { p_user: me.user.id, p_title: 'On and off', p_authors: [], p_status: STATUS.READING, p_day: '2026-01-01' });
  const set = (s, d) => me.rpc('book_set_status', { p_book: id, p_status: s, p_day: d });
  await set(STATUS.STOPPED, '2026-01-05'); await set(STATUS.READING, '2026-03-01');
  assert.deepEqual((await book('On and off')).book_reads.map((r) => r.started_on), ['2026-01-01']);
  await set(STATUS.TBR, '2026-03-02');
  assert.equal((await book('On and off')).book_reads.length, 0);
});

test('small rules', () => {
  assert.equal(sharedImage('<meta name="twitter:image" content=\'//cdn.example.com/a.jpg\'>', 'https://x.example.com/b'), 'https://cdn.example.com/a.jpg');
  assert.equal(sharedImage('<p>none</p>', 'https://x.example.com'), null);
  for (const bad of ['http://a.com', 'https://localhost', 'https://127.0.0.1', 'https://[::1]/', 'https://a.internal', 'nope']) assert.equal(isPublicUrl(bad), false, bad);
  assert.deepEqual(lookupPatch({ authors: ['Me'], pages: null, series_id: null }, { authors: ['X'], pages: 5, seriesName: 'Unknown' }, []), { pages: 5 });
  const numbered = { pages: null, seriesName: 'A', seriesNumber: 2 };
  const list = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  assert.deepEqual(lookupPatch({ series_id: null, series_no: null }, numbered, list), { series_id: 'a', series_no: 2 });
  assert.deepEqual(lookupPatch({ series_id: 'a', series_no: null }, numbered, list), { series_no: 2 });
  assert.deepEqual(lookupPatch({ series_id: 'a', series_no: 5 }, numbered, list), {}, 'yours stays');
  assert.deepEqual(lookupPatch({ series_id: 'b', series_no: null }, numbered, list), {}, 'a number from another series is not used');
});
