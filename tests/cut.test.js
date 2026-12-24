import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutOut } from '../app/cut.js';

const WHITE = [255, 255, 255, 255], RED = [200, 30, 40, 255], EMPTY = [0, 0, 0, 0];

/** A picture of one color with filled boxes on it: [left, top, width, height, color]. */
function drawing(width, height, color, boxes) {
  const data = new Uint8ClampedArray(width * height * 4);
  const fill = ([left, top, w, h, c]) => { for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) data.set(c, (y * width + x) * 4); };
  for (const box of [[0, 0, width, height, color], ...boxes]) fill(box);
  return { data, width, height };
}
const sizes = (pieces) => pieces.map((p) => [p.width, p.height]);
const alphaAt = (piece, x, y) => piece.data[(y * piece.width + x) * 4 + 3];

test('a sheet of stickers becomes single pictures, in reading order', () => {
  const sheet = [[120, 12, 50, 40, RED], [10, 10, 40, 40, RED], [20, 120, 60, 50, RED]];
  assert.deepEqual(sizes(cutOut(drawing(200, 200, WHITE, sheet))), [[40, 40], [50, 40], [60, 50]]);
  assert.deepEqual(sizes(cutOut(drawing(200, 200, EMPTY, sheet))), [[40, 40], [50, 40], [60, 50]]);
});

test('white inside a figure stays, the background around it goes', () => {
  const [piece] = cutOut(drawing(100, 100, WHITE, [[20, 20, 60, 60, RED], [40, 40, 20, 20, WHITE]]));
  assert.equal(alphaAt(piece, 30, 30), 255);
  const [round] = cutOut(drawing(100, 100, WHITE, [[40, 20, 20, 60, RED], [20, 40, 60, 20, RED]])); // a plus sign: its corners are background
  assert.equal(alphaAt(round, 0, 0), 0);
});

test('a small detail stays with the figure next to it, and dust far away goes', () => {
  const pieces = cutOut(drawing(200, 200, WHITE, [[20, 20, 60, 60, RED], [88, 20, 6, 6, RED], [180, 180, 3, 3, RED]]));
  assert.deepEqual(sizes(pieces), [[74, 60]]);
});

test('a photo without a plain background is left whole', () => {
  const photo = drawing(60, 60, WHITE, []);
  for (let i = 0; i < photo.data.length; i++) if (i % 4 !== 3) photo.data[i] = (i * 73) % 256;
  assert.deepEqual(cutOut(photo), []);
});

test('a picture of one color has nothing to cut', () => {
  assert.deepEqual(cutOut(drawing(30, 30, WHITE, [])), []);
  assert.deepEqual(cutOut(drawing(1, 1, WHITE, [])), []);
});
