// Reads a .zip file in the browser (and in Node), without a library.
const END_OF_LIST = 0x06054b50;
const END_SIZE = 22;
const ENTRY_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const STORED = 0;
const DEFLATED = 8;

/** Returns [{ name, bytes() }] for every file. A zip inside the zip is opened too: Notion nests big exports. */
export async function readZip(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - END_SIZE;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_LIST) end--;
  if (end < 0) throw new Error('This is not a zip file.');

  const files = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameSize = view.getUint16(at + 28, true);
    const header = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + ENTRY_SIZE, nameSize));
    at += ENTRY_SIZE + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (name.endsWith('/')) continue;
    const start = header + LOCAL_HEADER_SIZE + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    const packed = new Uint8Array(buffer, start, size);
    const bytes = () => unpack(packed, method, name);
    if (name.endsWith('.zip')) files.push(...await readZip((await bytes()).buffer));
    else files.push({ name, bytes });
  }
  return files;
}

async function unpack(packed, method, name) {
  if (method === STORED) return packed.slice();
  if (method !== DEFLATED) throw new Error(`"${name}" is packed in a way this page can't open.`);
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
