// Counts for the pages. Everything is worked out from the books and their reads.
import { STATUS } from './rules.js';

const DAY_MS = 86400000;
export const MONTHS_IN_YEAR = 12;

/** Today as YYYY-MM-DD in this device's time zone. */
export const today = () => new Intl.DateTimeFormat('en-CA').format(new Date());
export const yearOf = (day) => Number(day.slice(0, 4));
export const monthOf = (day) => Number(day.slice(5, 7)); // 1 to 12
const time = (day) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day, n) => new Date(time(day) + n * DAY_MS).toISOString().slice(0, 10);
/** How many days a read took, counting the first and the last day. */
export const daysBetween = (from, to) => Math.round((time(to) - time(from)) / DAY_MS) + 1;

/** Every finished read, newest first: [{ book, read }]. A book read twice is there twice. */
export function finishedReads(books) {
  return books
    .flatMap((book) => book.reads.filter((r) => r.finished_on).map((read) => ({ book, read })))
    .sort((a, b) => b.read.finished_on.localeCompare(a.read.finished_on));
}

export const readsInYear = (finished, year) => finished.filter(({ read }) => yearOf(read.finished_on) === year);
export const yearsOf = (finished) => [...new Set(finished.map(({ read }) => yearOf(read.finished_on)))].sort((a, b) => b - a);

/** Counts names: [[name, count]], most first. */
export function tally(names) {
  const counts = new Map();
  for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

export const average = (numbers) => (numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null);

/** The middle number when they are sorted, so a few very large ones do not change it much. Null for an empty list. */
export function median(numbers) {
  const sorted = numbers.toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return average(sorted.length % 2 ? [sorted[half]] : sorted.slice(half - 1, half + 1));
}

/** The newest finish date of a book, or '' when it was never finished. */
export const lastFinished = (book) => book.reads.find((r) => r.finished_on)?.finished_on ?? '';
/** Order of the quotes: the book you finished last comes first and its quotes stay together. Books you have not finished come after, then quotes without a book. */
export const byFinishDate = (a, b) => Boolean(b.book) - Boolean(a.book)
  || (a.book && (lastFinished(b.book).localeCompare(lastFinished(a.book)) || a.book.title.localeCompare(b.book.title) || a.book.id.localeCompare(b.book.id)))
  || 0;
/** How many times a book was finished, counting a read from before this journal. */
export const timesRead = (book) => book.reads.filter((r) => r.finished_on).length + (book.read_before ? 1 : 0);
/** Books that are the same story in different languages, as lists of two or more. */
export const sameStories = (books) => Object.values(Object.groupBy(books.filter((b) => b.work_id), (b) => b.work_id)).filter((list) => list.length > 1);

/** Where you should be today to reach the yearly goal: books ahead (positive) or behind (negative). */
export function goalPace(done, target, year, day) {
  if (yearOf(day) !== year) return done - target;
  const daysInYear = daysBetween(`${year}-01-01`, `${year}-12-31`);
  return done - Math.floor((target * daysBetween(`${year}-01-01`, day)) / daysInYear);
}

/** What happened on each day of a month: { finished: [book], reading: [book] } by day number. */
export function calendarMonth(books, year, month, todayIs) {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const first = `${prefix}-01`;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weekday = new Date(time(first)).getUTCDay();
  const days = Array.from({ length: count }, (_, i) => ({ day: addDays(first, i), finished: [], reading: [] }));
  for (const book of books) {
    for (const read of book.reads) {
      const until = read.finished_on ?? (book.status === STATUS.READING ? todayIs : read.started_on);
      for (const d of days) {
        if (d.day === read.finished_on) d.finished.push(book);
        else if (read.started_on && d.day >= read.started_on && d.day <= until) d.reading.push(book);
      }
    }
  }
  return { weekday, days };
}

/** The same pick all day long, a new one tomorrow. */
export function pickOfTheDay(list, day) {
  return list.length ? list[Math.floor(time(day) / DAY_MS) % list.length] : null;
}
