// Picks the tiny flowers of the Roses background. theme-roses.css says where they go; here each book, line and button gets its own flower, size and tilt.
// The choice follows from the text, so a flower stays the same when the page is redrawn. Only the big book on Home and the books under a quote get new flowers each time you open the app.

const BLOOMS = ['mini', 'pale', 'dark', 'peach', 'butter', 'cream', 'lilac', 'daisy', 'daisy-pink', 'cherry', 'wildrose', 'forget', 'anemone', 'pansy'];
const STEMS = ['bud', 'bud-cream', 'bud-peach', 'bud-wine', 'tulip-pink', 'tulip-butter', 'lavender', 'berries', 'bell'];
const LEAVES = ['leaf', 'fern', 'euca', 'heartleaf', 'tendril', 'single'];
const LIGHT = ['pale', 'peach', 'butter', 'cream', 'daisy', 'cherry', 'anemone']; // easy to see on a filled button
const TWIGS = ['twig-1', 'twig-2', 'twig-3', 'twig-4', 'twig-5', 'twig-6'];
const BUNCHES = ['sprig', 'garland', 'bunch-1', 'bunch-2', 'bunch-3', 'bunch-4', 'bunch-5', 'bunch-6'];
// For quotes: no big yellow or purple flowers. Some bunches still have a tiny one.
const QUOTE_BUNCHES = ['garland', 'bunch-1', 'bunch-2', 'bunch-6'];
const QUOTE_BLOOMS = ['mini', 'pale', 'dark', 'peach', 'cream', 'daisy', 'daisy-pink', 'cherry', 'wildrose', 'forget', 'anemone', 'bud', 'bud-cream', 'bud-peach', 'bud-wine', 'tulip-pink', 'berries', 'bell'];

const BOOK = '.vol';
const DECORATED = '#nav a, .top h1, .book h1, dialog h2, .extras h2, figcaption, .extras blockquote, .quote, .btn, .chip, .arrow, .story > div > small, .again > b, .again strong, .entry, .entry i, .n, .split i, .mini i, .bar i, .stack, .day, .day a';
const LARGE = '.slide, .side, .best, .again'; // places with large books
const QUOTED = '.source'; // the book under a quote
const ON_HOME = '.now'; // the big book you are reading
const WITH_QUOTE = '.slide, .quote'; // the quote and its book together
const THIS_VISIT = Math.random(); // another number each time the app is opened
const BARE_BOOKS = 0.08; // part of the books without flowers
const SECOND_FLOWER = 0.6; // part of the books with flowers on two opposite corners
const FLOWER_ON_LINE = 0.45; // part of the dotted lines in the authors list with a flower

// For each corner: where a bunch goes, where a single flower goes, and how to turn a bunch, which is drawn for the top left.
const CORNERS = {
  topLeft: { bunch: '-4% auto auto -6%', bloom: '-7% auto auto -13%', turn: 'scale(1, 1)' },
  topRight: { bunch: '-4% -6% auto auto', bloom: '-6% -10% auto auto', turn: 'scale(-1, 1)' },
  bottomLeft: { bunch: 'auto auto -4% -6%', bloom: 'auto auto -5% -13%', turn: 'scale(1, -1)' },
  bottomRight: { bunch: 'auto -6% -4% auto', bloom: 'auto -10% -5% auto', turn: 'scale(-1, -1)' },
};
const LEFT = [CORNERS.topLeft, CORNERS.bottomLeft];
const TOP_LEFT_FIRST = [CORNERS.topLeft, CORNERS.bottomRight];
const OPPOSITE = [TOP_LEFT_FIRST, [CORNERS.topRight, CORNERS.bottomLeft]]; // two flowers never share a side
const SPRIG_TURN = ' rotate(180deg)'; // the sprig is the only bunch drawn for the bottom right

/** Numbers from 0 to 1 that look random but are always the same for the same text. */
function randomFrom(text) {
  let seed = 2166136261;
  for (const c of text) seed = Math.imul(seed ^ c.codePointAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const pick = (random, list) => list[Math.floor(random() * list.length)];
/** Picks from a list, but never what was chosen from that list just before, so neighbors differ. */
const lastFrom = new Map();
function choose(random, list) {
  const chosen = pick(random, list.filter((x) => x !== lastFrom.get(list)));
  lastFrom.set(list, chosen);
  return chosen;
}
const between = (random, low, high) => low + random() * (high - low);
const art = (name) => `var(--${name})`;

/** Puts a bunch or a single flower on one corner of a book. `spot` is a or b: a book has two places for flowers. */
function plant(book, spot, corner, random, bunch, large) {
  const name = book.closest(QUOTED) ? choose(random, bunch ? QUOTE_BUNCHES : QUOTE_BLOOMS)
    : choose(random, bunch ? BUNCHES : random() < 0.7 ? BLOOMS : [...STEMS, ...LEAVES]);
  const size = bunch ? between(random, large ? 50 : 42, large ? 68 : 58) : between(random, large ? 18 : 22, large ? 27 : 33);
  book.style.setProperty(`--${spot}`, art(name));
  book.style.setProperty(`--${spot}-at`, bunch ? corner.bunch : corner.bloom);
  book.style.setProperty(`--${spot}-size`, `${size.toFixed(1)}%`);
  book.style.setProperty(`--${spot}-turn`, bunch ? corner.turn + (name === 'sprig' ? SPRIG_TURN : '') : `rotate(${between(random, -50, 50).toFixed(0)}deg)`);
}

function decorateBook(book, random) {
  if (book.querySelector('.corner-hearts')) return; // the hearts are enough
  const large = Boolean(book.closest(LARGE));
  book.style.setProperty('--later', `${between(random, 0, 0.8).toFixed(2)}s`);
  if (book.closest('.pile > :not(:last-child)')) { // the next book covers its right side
    if (random() >= BARE_BOOKS) plant(book, 'a', pick(random, LEFT), random, random() < 0.3, large);
    return;
  }
  const quoted = Boolean(book.closest(QUOTED)); // always has flowers at the top left and the bottom right
  if (!large && !quoted && random() < BARE_BOOKS) return;
  const corners = pick(random, OPPOSITE);
  const [first, second] = quoted ? TOP_LEFT_FIRST : random() < 0.5 ? corners : corners.toReversed();
  plant(book, 'a', first, random, (large && !quoted) || random() < 0.55, large);
  if (large || quoted || random() < SECOND_FLOWER) plant(book, 'b', second, random, random() < 0.25, large);
}

function decorate(el, random) {
  const set = (name, value) => el.style.setProperty(name, value);
  const isLine = el.matches('.entry i');
  set('--flower', isLine && random() >= FLOWER_ON_LINE ? 'none' : art(choose(random, BLOOMS)));
  set('--stem', art(choose(random, random() < 0.5 ? STEMS : LEAVES)));
  set('--any', art(choose(random, random() < 0.4 ? BLOOMS : random() < 0.5 ? STEMS : LEAVES)));
  set('--light', art(choose(random, LIGHT)));
  set('--twig', art(choose(random, TWIGS)));
  set('--bunch', art(choose(random, QUOTE_BUNCHES)));
  set('--tilt', `${between(random, -40, 40).toFixed(0)}deg`);
  set('--along', `${between(random, 8, 85).toFixed(0)}%`);
}

/** Where an element is on the page, such as "0.3.1": its number among its neighbors, and the same for the elements around it. */
function placeOf(el) {
  const numbers = [];
  for (let at = el; at.parentElement; at = at.parentElement) numbers.push([...at.parentElement.children].indexOf(at));
  return numbers.join('.');
}

/** The text that decides the flowers of a book. A cover picture has no text of its own, so a quote or the link to the book is used where books take turns. */
function seedOf(book) {
  if (book.closest(QUOTED)) return `${THIS_VISIT} ${book.closest(WITH_QUOTE).textContent}`;
  if (book.closest(ON_HOME)) return `${THIS_VISIT} ${book.closest('a').href}`;
  return `${placeOf(book)} ${book.textContent}`;
}

const decorated = new WeakSet(); // each element gets its flowers once
function decorateAll(root) {
  const found = root.querySelectorAll(`${BOOK}, ${DECORATED}`);
  for (const el of [root, ...found]) {
    const isBook = el.matches(BOOK);
    if (decorated.has(el) || (!isBook && !el.matches(DECORATED))) continue;
    decorated.add(el);
    const random = randomFrom(isBook ? seedOf(el) : `${placeOf(el)} ${el.textContent}`);
    if (isBook) decorateBook(el, random); else decorate(el, random);
  }
}

// Every page, list and pop-up is written as new HTML, so new elements get their flowers as they arrive, before they are on the screen.
new MutationObserver((changes) => {
  lastFrom.clear(); // the same page starts the same way
  for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof HTMLElement && node.isConnected) decorateAll(node);
}).observe(document.body, { childList: true, subtree: true });
decorateAll(document.body);
