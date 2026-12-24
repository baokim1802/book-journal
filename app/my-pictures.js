// Reads the pictures you choose for the My pictures background and cuts the figures out of them. Nothing is saved here.
import { cutOut } from './cut.js';
import { PLACE, movingKind, openPicture, toCanvas } from './data.js';

const CUT_SIDE = 1500; // pixels; a sheet of stickers is cut at this size
const PIECE_SIDE = 480; // no figure is shown larger than this
const WHOLE_SIDE = 1200;
const JPEG_QUALITY = 0.85;

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

function canvasOf(piece) {
  const canvas = Object.assign(document.createElement('canvas'), { width: piece.width, height: piece.height });
  canvas.getContext('2d').putImageData(new ImageData(piece.data, piece.width, piece.height), 0, 0);
  return canvas;
}

/** What one file can become: its figures, and the whole picture. `chosen` says what is ticked at first. The largest figure sits next to your book. */
export async function readPicture(file) {
  const moving = await movingKind(file);
  if (moving) return [{ blob: new Blob([file], { type: moving.type }), place: PLACE.FRIEND, chosen: true }]; // cutting it would stop it
  const bitmap = await openPicture(file);
  const pieces = cutOut(pixelsOf(toCanvas(bitmap, CUT_SIDE)));
  const largest = pieces.reduce((best, piece) => (piece.width * piece.height > best.width * best.height ? piece : best), pieces[0]);
  const figures = await Promise.all(pieces.map(async (piece) => ({
    blob: await toBlob(toCanvas(canvasOf(piece), PIECE_SIDE), 'image/png'), place: piece === largest ? PLACE.FRIEND : PLACE.CHARM, chosen: true,
  })));
  const whole = toCanvas(bitmap, WHOLE_SIDE);
  const isSolid = pixelsOf(whole).data.every((value, i) => i % 4 !== 3 || value === 255);
  return [...figures, { blob: await (isSolid ? toBlob(whole, 'image/jpeg', JPEG_QUALITY) : toBlob(whole, 'image/png')), place: PLACE.SCENE, chosen: !figures.length }];
}
