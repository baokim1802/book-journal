// Picks the tiny flowers of the Roses background, and the charms of the other backgrounds. theme-roses.css and theme-charms.css say where they go; here each book, line and button gets its own flower or charm, size and tilt.
// The choice follows from the text, so a flower stays the same when the page is redrawn. Home and the books under a quote get new flowers each time you open the app, and the tiny ones on Home also when the next book comes.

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
const TINY_ON_HOME = '.shelf, .numbers-row'; // the row of books and the year in numbers
const TURN = 'data-odd-turn'; // app.js changes it when the next book comes
const OPENING = 'pop'; // the animation of a flower that opens
const CLOSING = 'closing'; // on the boxes whose flowers are closing
const CLOSING_MS = 1100; // until the last flower has closed: the longest wait and the animation in theme-roses.css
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
const SPOTS_ABOVE = ['-2px -16px auto auto', '-5px auto auto -15px']; // places around a number on Home
const SPOTS = [...SPOTS_ABOVE, 'auto -17px 4px auto'];
const FLOWER_ON_MONTH = 0.35; // part of the months on Home with a flower
const CHARMS = ['charm-1', 'charm-2', 'charm-3', 'charm-4']; // each background has its own pictures for these names
const CHARM_ON_BOOK = 0.5; // part of the books with a charm; a large book always has one
const CHARM_CORNERS = ['-6% auto auto -11%', 'auto auto -4% -11%', 'auto -9% -4% auto']; // the first two are on the left side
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

let turns = 0; // how often another book or quote came
/** One of the places for a tiny flower on Home: any of them at first, and another one at every turn. */
const nextPlace = (el, places) => places[(Math.floor(randomFrom(`${THIS_VISIT} ${placeOf(el)}`)() * places.length) + turns) % places.length];

function decorateBook(book, random) {
  if (book.querySelector('.corner-hearts')) return; // the hearts are enough
  for (const spot of ['--a', '--b']) book.style.removeProperty(spot); // those of the turn before
  const large = Boolean(book.closest(LARGE));
  book.style.setProperty('--later', `${between(random, 0, 0.8).toFixed(2)}s`);
  if (book.closest('.pile > :not(:last-child)')) { // the next book covers its right side
    if (random() >= BARE_BOOKS) plant(book, 'a', pick(random, LEFT), random, random() < 0.3, large);
    return;
  }
  const quoted = Boolean(book.closest(QUOTED)); // always has flowers at the top left and the bottom right
  if (!large && !quoted && random() < BARE_BOOKS) return;
  const corners = book.closest(TINY_ON_HOME) ? nextPlace(book, OPPOSITE) : pick(random, OPPOSITE);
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
  if (!el.closest(TINY_ON_HOME)) return;
  set('--spot', nextPlace(el, el.closest('.lang') ? SPOTS_ABOVE : SPOTS)); // words stand right next to the language numbers
  set('--on-month', random() < FLOWER_ON_MONTH ? art(choose(random, [...BLOOMS, ...STEMS])) : 'none');
  set('--later', `${between(random, 0, 0.8).toFixed(2)}s`);
}

/** Picks the charm of a book, a title or a day. It stays the same when the next book comes. */
function giveCharm(el, isBook) {
  const random = randomFrom(`${placeOf(el)} ${el.textContent} ${el.closest('a')?.href ?? ''}`);
  const set = (name, value) => el.style.setProperty(name, value);
  const large = isBook && Boolean(el.closest(LARGE));
  if (isBook && (el.querySelector('.corner-hearts') || (!large && random() >= CHARM_ON_BOOK))) return;
  set('--charm', art(choose(random, CHARMS)));
  set('--lean', `${between(random, -14, 14).toFixed(0)}deg`);
  if (!isBook) return;
  set('--charm-at', pick(random, el.closest('.pile > :not(:last-child)') ? CHARM_CORNERS.slice(0, 2) : CHARM_CORNERS)); // in a pile the next book covers the right side
  set('--charm-size', `${between(random, large ? 19 : 24, large ? 23 : 30).toFixed(1)}%`);
  set('--charm-later', `${between(random, 0, 0.8).toFixed(2)}s`);
}

/** Where an element is on the page, such as "0.3.1": its number among its neighbors, and the same for the elements around it. */
function placeOf(el) {
  const numbers = [];
  for (let at = el; at.parentElement; at = at.parentElement) numbers.push([...at.parentElement.children].indexOf(at));
  return numbers.join('.');
}

/** The text that decides the flowers of an element. A cover picture has no text of its own, so a quote or the link to the book is used where books take turns. */
function seedOf(el) {
  if (el.matches(BOOK) && el.closest(QUOTED)) return `${THIS_VISIT} ${el.closest(WITH_QUOTE).textContent}`;
  if (el.matches(BOOK) && el.closest(ON_HOME)) return `${THIS_VISIT} ${el.closest('a').href}`;
  const usual = `${placeOf(el)} ${el.textContent}`;
  return el.closest(TINY_ON_HOME) ? `${THIS_VISIT} ${turns} ${usual}` : usual;
}

const decorated = new WeakSet(); // each element gets its flowers once
function decorateAll(root) {
  const found = root.querySelectorAll(`${BOOK}, ${DECORATED}`);
  for (const el of [root, ...found]) {
    const isBook = el.matches(BOOK);
    if (decorated.has(el) || (!isBook && !el.matches(DECORATED))) continue;
    decorated.add(el);
    giveCharm(el, isBook);
    const random = randomFrom(seedOf(el));
    if (isBook) decorateBook(el, random); else decorate(el, random);
  }
}

const isOpening = (box) => box.getAnimations({ subtree: true }).some((animation) => animation.animationName === OPENING);
let closingTimer;
/** Closes the tiny flowers on Home and opens others in new places. Flowers that have not finished opening are changed at once. */
function decorateAgain() {
  turns += 1;
  clearTimeout(closingTimer);
  const boxes = [...document.querySelectorAll(TINY_ON_HOME)];
  const change = () => {
    for (const box of boxes) {
      for (const el of box.querySelectorAll('*')) decorated.delete(el);
      decorateAll(box);
      box.classList.remove(CLOSING); // now the new ones open
    }
  };
  if (boxes.some(isOpening)) return change();
  for (const box of boxes) box.classList.add(CLOSING);
  closingTimer = setTimeout(change, CLOSING_MS);
}

// Every page, list and pop-up is written as new HTML, so new elements get their flowers as they arrive, before they are on the screen.
const observer = new MutationObserver((changes) => {
  lastFrom.clear(); // the same page starts the same way
  if (changes.some((change) => change.attributeName === TURN)) decorateAgain();
  for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof HTMLElement && node.isConnected) decorateAll(node);
});
observer.observe(document.body, { childList: true, subtree: true });
observer.observe(document.documentElement, { attributeFilter: [TURN] });
decorateAll(document.body);
