// Cuts the figures out of a picture: takes away a plain background and splits a sheet of stickers into single ones.
// It works on pixels in the browser: { data, width, height }, with four bytes (red, green, blue, alpha) for each pixel.

const CHANNELS = 4;
const OPAQUE = 255;
const SEE_THROUGH = 16; // alpha below this counts as empty
const SAME_COLOR = 38; // how far a color may be from the background and still belong to it: a JPG is never one exact color
const SOFT_EDGE = 110; // a pixel on the edge of a figure is a mix of figure and background up to this distance
const PLAIN_BORDER = 0.6; // part of the outer pixels with one color that makes a background plain
const GAP = 0.012; // parts of a figure closer than this part of the picture belong together
const SMALL_PART = 0.06; // a part smaller than this share of the largest one is a detail, such as a heart next to a figure
const REACH = 0.08; // a detail this near a figure stays with it; others are dust
export const MAX_PIECES = 24; // from one picture

const middle = (numbers) => numbers.sort((a, b) => a - b)[numbers.length >> 1];

function* borderOf(width, height) {
  for (let x = 0; x < width; x++) { yield x; yield (height - 1) * width + x; }
  for (let y = 1; y < height - 1; y++) { yield y * width; yield y * width + width - 1; }
}

/** Which pixels belong to the background (1), or null when the picture has no plain one. */
function backgroundOf({ data, width, height }) {
  const border = [...borderOf(width, height)];
  const isEmpty = (p) => data[p * CHANNELS + 3] < SEE_THROUGH;
  const away = new Uint8Array(width * height);
  if (border.filter(isEmpty).length > border.length * PLAIN_BORDER) {
    for (let p = 0; p < away.length; p++) away[p] = isEmpty(p) ? 1 : 0;
    return { away };
  }
  const color = [0, 1, 2].map((c) => middle(border.map((p) => data[p * CHANNELS + c])));
  const [red, green, blue] = color;
  const distance = (p) => Math.sqrt((data[p * CHANNELS] - red) ** 2 + (data[p * CHANNELS + 1] - green) ** 2 + (data[p * CHANNELS + 2] - blue) ** 2);
  const isPlain = (p) => isEmpty(p) || distance(p) <= SAME_COLOR;
  const queue = border.filter(isPlain);
  if (queue.length < border.length * PLAIN_BORDER) return null;
  // Goes inward from the edges, so a white part inside a figure stays.
  for (const p of queue) away[p] = 1;
  const visit = (p) => { if (!away[p] && isPlain(p)) { away[p] = 1; queue.push(p); } };
  while (queue.length) {
    const p = queue.pop();
    const x = p % width;
    if (x > 0) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p < width * (height - 1)) visit(p + width);
  }
  return { away, color, distance };
}

/** Makes the pixels next to the background partly see-through and takes the background color out of them, so there is no pale line around a figure. */
function softenEdges({ data, width, height }, { away, color, distance }) {
  const isEdge = (p) => {
    const x = p % width;
    return (x > 0 && away[p - 1]) || (x < width - 1 && away[p + 1]) || (p >= width && away[p - width]) || (p < width * (height - 1) && away[p + width]);
  };
  for (let p = 0; p < away.length; p++) {
    if (away[p] || !isEdge(p)) continue;
    const share = Math.min(1, distance(p) / SOFT_EDGE);
    const at = p * CHANNELS;
    color.forEach((value, c) => { data[at + c] = (data[at + c] - value * (1 - share)) / share; }); // the array keeps it between 0 and 255
    data[at + 3] = Math.min(data[at + 3], share * OPAQUE);
  }
}

/** The connected parts of what is left. Works on small squares instead of pixels, so parts with a narrow gap between them count as one. */
function partsOf({ width, height }, away) {
  const cell = Math.max(1, Math.round(Math.max(width, height) * GAP / 2));
  const columns = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const cellOf = (p) => Math.floor(Math.floor(p / width) / cell) * columns + Math.floor((p % width) / cell);
  const count = new Uint32Array(columns * rows);
  for (let p = 0; p < away.length; p++) if (!away[p]) count[cellOf(p)] += 1;
  const partAt = new Int32Array(columns * rows).fill(-1);
  const parts = [];
  for (let start = 0; start < count.length; start++) {
    if (!count[start] || partAt[start] >= 0) continue;
    const part = { size: 0, left: columns, right: 0, top: rows, bottom: 0 };
    const queue = [start];
    partAt[start] = parts.length;
    while (queue.length) {
      const at = queue.pop();
      const x = at % columns, y = Math.floor(at / columns);
      part.size += count[at];
      part.left = Math.min(part.left, x); part.right = Math.max(part.right, x);
      part.top = Math.min(part.top, y); part.bottom = Math.max(part.bottom, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(columns - 1, x + 1); nx++) {
          const next = ny * columns + nx;
          if (count[next] && partAt[next] < 0) { partAt[next] = parts.length; queue.push(next); }
        }
      }
    }
    parts.push(part);
  }
  return { parts, partOf: (p) => partAt[cellOf(p)], reach: Math.max(columns, rows) * REACH };
}

const between = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));

/** The figures in a picture, each cut to its own size, from the top left to the bottom right. Empty when there is no plain background to take away. */
export function cutOut(image) {
  const background = backgroundOf(image);
  if (!background) return [];
  if (background.color) softenEdges(image, background);
  const { parts, partOf, reach } = partsOf(image, background.away);
  if (!parts.length) return [];
  const largest = Math.max(...parts.map((part) => part.size));
  const figures = parts.filter((part) => part.size >= largest * SMALL_PART).sort((a, b) => b.size - a.size).slice(0, MAX_PIECES);
  const ownerOf = parts.map((part) => {
    if (figures.includes(part)) return part;
    const near = figures.reduce((best, figure) => (between(part, figure) < between(part, best) ? figure : best));
    return between(part, near) <= reach ? near : null;
  });

  const boxes = new Map(figures.map((figure) => [figure, { left: image.width, right: 0, top: image.height, bottom: 0 }]));
  const figureAt = (p) => (background.away[p] ? null : ownerOf[partOf(p)]);
  const { width, data } = image;
  for (let p = 0; p < background.away.length; p++) {
    const box = boxes.get(figureAt(p));
    if (!box) continue;
    const x = p % width, y = Math.floor(p / width);
    box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
  }
  const height = largest ** 0.5; // figures whose tops are this near stand in one row
  return [...boxes].sort(([, a], [, b]) => (Math.abs(a.top - b.top) > height / 2 ? a.top - b.top : a.left - b.left)).map(([figure, box]) => {
    const piece = { width: box.right - box.left + 1, height: box.bottom - box.top + 1 };
    piece.data = new Uint8ClampedArray(piece.width * piece.height * CHANNELS);
    for (let y = 0; y < piece.height; y++) {
      for (let x = 0; x < piece.width; x++) {
        const p = (box.top + y) * width + box.left + x;
        if (figureAt(p) === figure) piece.data.set(data.subarray(p * CHANNELS, (p + 1) * CHANNELS), (y * piece.width + x) * CHANNELS);
      }
    }
    return piece;
  });
}
