/**
 * Prepare web assets from a real roomscan-recon run.
 *
 * Reads the binary PLY fused cloud + the textured GLB produced by the pipeline and writes
 * compact files into public/data/. Run once; the outputs are committed so the site builds
 * without the source run present.
 *
 *   node scripts/prepare-assets.mjs [--src <stage_a dir>]
 *
 * Point cloud format written (public/data/cloud.bin), little-endian:
 *   magic    "V23C"              4 bytes
 *   version  uint32 = 2          4
 *   count    uint32              4
 *   pad      uint32 = 0          4
 *   bbox     float32 * 6         24   (minx,miny,minz,maxx,maxy,maxz, after centring)
 *   centroid float32 * 3         12   (the offset subtracted from every point)
 *   pos      float32 * 3 * count      (metres, centred on the cloud centroid, Z-up as produced)
 *   col      uint8   * 3 * count
 * Total header: 52 bytes.
 *
 * The centroid matters: point positions are written centroid-relative, but mesh.glb is copied
 * with its original coordinates. The viewer needs the centroid to put the two in the same place.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const argSrc = process.argv.indexOf('--src');
const SRC = argSrc !== -1 ? process.argv[argSrc + 1] : 'C:/Users/itz_k/roomscan/stage_a';

const CLOUD_PLY = join(SRC, 'run_A_tex/spatial_map/fused_cloud.ply');
const MESH_GLB = join(SRC, 'recon_A_tex/mesh/mesh.glb');
const FRAMES_DIR = join(SRC, 'bundle_A_tex/images');
const OUT_DIR = join(ROOT, 'public/data');
const FRAMES_OUT = join(OUT_DIR, 'frames');

/** Target point count for the web. Full cloud is 167k; 90k keeps the room readable at ~1.1 MB. */
const TARGET_POINTS = 90000;

/** Deterministic PRNG so the decimation is reproducible across runs. */
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseBinaryPly(buf) {
  const headerEnd = buf.indexOf('end_header\n', 0, 'ascii');
  if (headerEnd === -1) throw new Error('not a PLY with an ascii header');
  const header = buf.subarray(0, headerEnd).toString('ascii');
  const dataStart = headerEnd + 'end_header\n'.length;

  if (!/format\s+binary_little_endian/.test(header)) {
    throw new Error('expected binary_little_endian PLY');
  }
  const countMatch = header.match(/element\s+vertex\s+(\d+)/);
  if (!countMatch) throw new Error('no vertex element in PLY header');
  const count = Number(countMatch[1]);

  // Walk the vertex properties to find byte offsets; do not assume the layout.
  const SIZES = { char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4, double: 8,
                  int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4, float32: 4, float64: 8 };
  const props = [];
  let inVertex = false;
  for (const line of header.split('\n')) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'element') inVertex = t[1] === 'vertex';
    else if (t[0] === 'property' && inVertex) {
      if (t[1] === 'list') throw new Error('list properties in the vertex element are not supported');
      props.push({ type: t[1], name: t[2] });
    }
  }
  let stride = 0;
  const offsets = {};
  for (const p of props) {
    const size = SIZES[p.type];
    if (!size) throw new Error(`unknown PLY property type: ${p.type}`);
    offsets[p.name] = { offset: stride, type: p.type };
    stride += size;
  }
  for (const need of ['x', 'y', 'z']) {
    if (!offsets[need]) throw new Error(`PLY is missing property ${need}`);
  }
  const hasColour = offsets.red && offsets.green && offsets.blue;
  return { buf, dataStart, count, stride, offsets, hasColour };
}

function readScalar(buf, at, type) {
  switch (type) {
    case 'double': case 'float64': return buf.readDoubleLE(at);
    case 'float': case 'float32': return buf.readFloatLE(at);
    case 'uchar': case 'uint8': return buf.readUInt8(at);
    case 'char': case 'int8': return buf.readInt8(at);
    case 'ushort': case 'uint16': return buf.readUInt16LE(at);
    case 'short': case 'int16': return buf.readInt16LE(at);
    case 'uint': case 'uint32': return buf.readUInt32LE(at);
    case 'int': case 'int32': return buf.readInt32LE(at);
    default: throw new Error(`unhandled type ${type}`);
  }
}

function main() {
  if (!existsSync(CLOUD_PLY)) {
    console.error(`[prepare-assets] source cloud not found: ${CLOUD_PLY}`);
    console.error('[prepare-assets] public/data/ is committed, so the site still builds. Skipping.');
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });

  const ply = parseBinaryPly(readFileSync(CLOUD_PLY));
  console.log(`[prepare-assets] PLY: ${ply.count} vertices, stride ${ply.stride}, colour=${!!ply.hasColour}`);

  // Pass 1: read every point, accumulate the centroid.
  const xs = new Float64Array(ply.count);
  const ys = new Float64Array(ply.count);
  const zs = new Float64Array(ply.count);
  const cols = new Uint8Array(ply.count * 3);
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < ply.count; i++) {
    const base = ply.dataStart + i * ply.stride;
    const x = readScalar(ply.buf, base + ply.offsets.x.offset, ply.offsets.x.type);
    const y = readScalar(ply.buf, base + ply.offsets.y.offset, ply.offsets.y.type);
    const z = readScalar(ply.buf, base + ply.offsets.z.offset, ply.offsets.z.type);
    xs[i] = x; ys[i] = y; zs[i] = z;
    cx += x; cy += y; cz += z;
    if (ply.hasColour) {
      cols[i * 3] = readScalar(ply.buf, base + ply.offsets.red.offset, ply.offsets.red.type);
      cols[i * 3 + 1] = readScalar(ply.buf, base + ply.offsets.green.offset, ply.offsets.green.type);
      cols[i * 3 + 2] = readScalar(ply.buf, base + ply.offsets.blue.offset, ply.offsets.blue.type);
    } else {
      cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = 180;
    }
  }
  cx /= ply.count; cy /= ply.count; cz /= ply.count;

  // Deterministic decimation to TARGET_POINTS.
  const keepEvery = ply.count / Math.min(TARGET_POINTS, ply.count);
  const rand = mulberry32(0xC0FFEE);
  const idx = [];
  for (let i = 0; i < ply.count; i++) {
    if (keepEvery <= 1 || rand() < 1 / keepEvery) idx.push(i);
  }
  const n = idx.length;

  const pos = new Float32Array(n * 3);
  const col = new Uint8Array(n * 3);
  let minx = Infinity, miny = Infinity, minz = Infinity;
  let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
  for (let k = 0; k < n; k++) {
    const i = idx[k];
    const x = xs[i] - cx, y = ys[i] - cy, z = zs[i] - cz;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    col[k * 3] = cols[i * 3]; col[k * 3 + 1] = cols[i * 3 + 1]; col[k * 3 + 2] = cols[i * 3 + 2];
    if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
    if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
  }

  const HEADER = 52;
  const out = Buffer.alloc(HEADER + n * 12 + n * 3);
  out.write('V23C', 0, 'ascii');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(n, 8);
  out.writeUInt32LE(0, 12);
  const bbox = [minx, miny, minz, maxx, maxy, maxz];
  bbox.forEach((v, i) => out.writeFloatLE(v, 16 + i * 4));
  [cx, cy, cz].forEach((v, i) => out.writeFloatLE(v, 40 + i * 4));
  Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength).copy(out, HEADER);
  Buffer.from(col.buffer, col.byteOffset, col.byteLength).copy(out, HEADER + n * 12);

  writeFileSync(join(OUT_DIR, 'cloud.bin'), out);
  console.log(
    `[prepare-assets] cloud.bin: ${n} points, ${(out.length / 1024 / 1024).toFixed(2)} MB, ` +
    `extent ${(maxx - minx).toFixed(2)} x ${(maxy - miny).toFixed(2)} x ${(maxz - minz).toFixed(2)} m`
  );

  if (existsSync(MESH_GLB)) {
    copyFileSync(MESH_GLB, join(OUT_DIR, 'mesh.glb'));
    const kb = (readFileSync(MESH_GLB).length / 1024).toFixed(0);
    console.log(`[prepare-assets] mesh.glb copied (${kb} KB)`);
  } else {
    console.warn(`[prepare-assets] mesh not found: ${MESH_GLB}`);
  }
}

/**
 * Contact sheet of the real input frames, downscaled and desaturated.
 *
 * Greyscale is both a design decision and an honest one: the demo scan is a synthetic room
 * with a saturated colour-checker texture, and showing it at full chroma would imply the
 * pipeline produces rainbow rooms. Desaturated, it reads as what it is — a test pattern.
 */
async function buildFrames() {
  if (!existsSync(FRAMES_DIR)) {
    console.warn(`[prepare-assets] frames not found: ${FRAMES_DIR} (skipping contact sheet)`);
    return;
  }
  let sharp;
  try {
    ({ default: sharp } = await import('sharp'));
  } catch {
    console.warn('[prepare-assets] sharp unavailable, skipping contact sheet');
    return;
  }
  const files = readdirSync(FRAMES_DIR).filter((f) => /\.jpe?g$/i.test(f)).sort();
  if (!files.length) return;
  mkdirSync(FRAMES_OUT, { recursive: true });

  let total = 0;
  for (let i = 0; i < files.length; i++) {
    const out = join(FRAMES_OUT, `f${String(i).padStart(2, '0')}.jpg`);
    await sharp(join(FRAMES_DIR, files[i]))
      .resize(320, 240, { fit: 'cover' })
      .grayscale()
      .jpeg({ quality: 74, progressive: true })
      .toFile(out);
    total += readFileSync(out).length;
  }
  console.log(
    `[prepare-assets] frames: ${files.length} thumbnails, ${(total / 1024).toFixed(0)} KB total`
  );
}

main();
await buildFrames();
