import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = path.resolve(process.argv[2] ?? path.join(project, '../glorton-research/newgrounds-original.swf'));
const output = path.resolve(process.argv[3] ?? path.join(project, 'src/game/stage-data.json'));
const raw = fs.readFileSync(input);
const signature = raw.toString('ascii', 0, 3);
if (!['CWS', 'FWS'].includes(signature)) throw new Error('Expected a CWS/FWS SWF');
const bytes = signature === 'CWS' ? zlib.inflateSync(raw.subarray(8)) : raw.subarray(8);
if (bytes.length + 8 !== raw.readUInt32LE(4)) throw new Error('SWF length mismatch');
let bit = 0;
function bits(n, signed = false) {
  let value = 0;
  for (let i = 0; i < n; i++, bit++) value = value * 2 + ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
  return signed && value >= 2 ** (n - 1) ? value - 2 ** n : value;
}
function rect(at) {
  bit = at * 8;
  const n = bits(5);
  return {value: [bits(n, true), bits(n, true), bits(n, true), bits(n, true)].map(v => v / 20), end: Math.ceil(bit / 8)};
}
function matrix(at) {
  bit = at * 8;
  let sx = 1, sy = 1, r0 = 0, r1 = 0;
  if (bits(1)) { const n = bits(5); sx = bits(n, true) / 65536; sy = bits(n, true) / 65536; }
  if (bits(1)) { const n = bits(5); r0 = bits(n, true) / 65536; r1 = bits(n, true) / 65536; }
  const n = bits(5), tx = bits(n, true) / 20, ty = bits(n, true) / 20;
  return {value: {sx, sy, r0, r1, tx, ty}, end: Math.ceil(bit / 8)};
}
function string(at) {
  const end = bytes.indexOf(0, at);
  if (end < 0) throw new Error('Unterminated SWF string');
  return {value: bytes.toString('utf8', at, end), end: end + 1};
}
function colorEnd(at) {
  bit = at * 8;
  const add = bits(1), mult = bits(1), n = bits(4);
  bit += 4 * n * (add + mult);
  return Math.ceil(bit / 8);
}
const sprites = new Map(), shapes = new Map(), exports = new Map(), actions = [];
function readActions(start, end, scope) {
  const rows = [];
  let at = start, pool = [];
  while (at < end) {
    const offset = at + 8, code = bytes[at++];
    if (!code) break;
    let size = 0;
    if (code >= 128) { size = bytes.readUInt16LE(at); at += 2; }
    const stop = at + size;
    if (stop > end) throw new Error('Action overflow');
    let q = at;
    const row = {code, offset};
    if (code === 136) {
      const count = bytes.readUInt16LE(q); q += 2; pool = [];
      for (let i = 0; i < count; i++) { const s = string(q); pool.push(s.value); q = s.end; }
    }
    if (code === 150) {
      row.values = [];
      while (q < stop) {
        const kind = bytes[q++];
        if (kind === 0) { const s = string(q); row.values.push(s.value); q = s.end; }
        else if (kind === 1) { row.values.push(bytes.readFloatLE(q)); q += 4; }
        else if (kind === 2) row.values.push(null);
        else if (kind === 3) row.values.push({undefined: true});
        else if (kind === 4) row.values.push({register: bytes[q++]});
        else if (kind === 5) row.values.push(Boolean(bytes[q++]));
        else if (kind === 6) { row.values.push(Buffer.concat([bytes.subarray(q + 4, q + 8), bytes.subarray(q, q + 4)]).readDoubleLE()); q += 8; }
        else if (kind === 7) { row.values.push(bytes.readInt32LE(q)); q += 4; }
        else if (kind === 8) row.values.push(pool[bytes[q++]]);
        else if (kind === 9) { row.values.push(pool[bytes.readUInt16LE(q)]); q += 2; }
        else throw new Error('Unknown ActionPush type ' + kind);
      }
    }
    if (code === 153 || code === 157) row.target = stop + bytes.readInt16LE(at) + 8;
    // Function bodies are nested after the declaration, outside its action length.
    let next = stop;
    if (code === 155 || code === 142) {
      q = string(at).end;
      const count = bytes.readUInt16LE(q); q += 2;
      if (code === 142) q += 3;
      for (let i = 0; i < count; i++) { if (code === 142) q++; q = string(q).end; }
      const bodySize = bytes.readUInt16LE(q); q += 2;
      next = Math.max(stop, q + bodySize);
    }
    rows.push(row); at = next;
  }
  actions.push({scope, rows});
}
function tags(start, end, parent = 'root') {
  let at = start, frame = 1;
  while (at + 2 <= end) {
    const tagOffset = at + 8, header = bytes.readUInt16LE(at); at += 2;
    const code = header >> 6;
    let size = header & 63;
    if (size === 63) { size = bytes.readUInt32LE(at); at += 4; }
    const stop = at + size;
    if (stop > end) throw new Error('Tag overflow');
    if (!code) break;
    if (code === 1) frame++;
    if ([2, 22, 32, 83].includes(code)) shapes.set(bytes.readUInt16LE(at), rect(at + 2).value);
    if (code === 39) {
      const id = bytes.readUInt16LE(at);
      sprites.set(id, {frames: bytes.readUInt16LE(at + 2), placements: [], removals: [], unsupportedPlacements: []});
      tags(at + 4, stop, id);
    }
    if (code === 56) {
      let q = at + 2;
      for (let i = 0; i < bytes.readUInt16LE(at); i++) {
        const id = bytes.readUInt16LE(q); q += 2; const s = string(q); q = s.end;
        exports.set(s.value, {id, offset: tagOffset});
      }
    }
    if (parent !== 'root' && [26, 70].includes(code)) {
      let q = at;
      const flags = bytes[q++], flags2 = code === 70 ? bytes[q++] : 0;
      const depth = bytes.readUInt16LE(q); q += 2;
      if ((flags2 & 8) || ((flags2 & 16) && (flags & 2))) q = string(q).end;
      const placement = {frame, depth, offset: tagOffset};
      if (flags & 2) { placement.id = bytes.readUInt16LE(q); q += 2; }
      if (flags & 4) { const m = matrix(q); placement.matrix = m.value; q = m.end; }
      if (flags & 8) q = colorEnd(q);
      if (flags & 16) q += 2;
      if (flags & 32) placement.name = string(q).value;
      sprites.get(parent).placements.push(placement);
    }
    if (parent !== 'root' && [4, 94].includes(code)) sprites.get(parent).unsupportedPlacements.push(tagOffset);
    if (parent !== 'root' && [5, 28].includes(code)) {
      sprites.get(parent).removals.push({frame, depth: bytes.readUInt16LE(at + (code === 5 ? 2 : 0)), offset: tagOffset});
    }
    if (code === 12) readActions(at, stop, parent + ':frame:' + frame);
    at = stop;
  }
}
const header = rect(0), fps = bytes.readUInt16LE(header.end) / 256;
tags(header.end + 4, bytes.length);
const identity = {sx: 1, sy: 1, r0: 0, r1: 0, tx: 0, ty: 0};
function transform(box, m) {
  const points = [[box[0], box[2]], [box[1], box[2]], [box[0], box[3]], [box[1], box[3]]]
    .map(([x, y]) => [m.sx * x + m.r1 * y + m.tx, m.r0 * x + m.sy * y + m.ty]);
  return [Math.min(...points.map(p => p[0])), Math.max(...points.map(p => p[0])),
    Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[1]))];
}
function localBounds(id, seen = new Set()) {
  if (shapes.has(id)) return shapes.get(id);
  const sprite = sprites.get(id);
  if (!sprite || seen.has(id)) throw new Error('Unresolved collision symbol ' + id);
  if (sprite.frames !== 1 || sprite.unsupportedPlacements.length) throw new Error('Unsupported collision child ' + id);
  const chain = new Set(seen).add(id);
  const boxes = sprite.placements.filter(p => p.frame === 1 && p.id !== undefined)
    .map(p => transform(localBounds(p.id, chain), p.matrix ?? identity));
  if (!boxes.length) throw new Error('Empty collision symbol ' + id);
  return [Math.min(...boxes.map(b => b[0])), Math.max(...boxes.map(b => b[1])),
    Math.min(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
}
const names = {rooftop: 'Rooftop', mogadishu: 'Mogadishu', b52: 'B52', space: 'Space'};
const descriptions = {
  rooftop: 'Central rooftop, side ledges and the helicopter platform.',
  mogadishu: 'Wide city arena with multiple building tops and raised ledges.',
  b52: 'Aircraft hull with two independently animated wing platforms.',
  space: 'Scattered islands at several heights with a left-side ledge.',
};
const rooftopIds = {Fixed1: 'roof', Moving2: 'upper', Moving1: 'left', Moving3: 'right', Fixed4: 'right-block', Fixed5: 'left-block', Moving4: 'moving'};
const setup = actions.find(a => a.scope === 'root:frame:51')?.rows;
if (!setup) throw new Error('Missing stage setup actions');
const round = value => Math.round(value * 100) / 100;
const stages = {};
for (const [id, name] of Object.entries(names)) {
  const exported = exports.get(name);
  if (!exported) throw new Error('Missing stage export ' + name);
  const sprite = sprites.get(exported.id);
  if (!sprite || sprite.unsupportedPlacements.length) throw new Error('Unsupported stage timeline ' + name);
  const branch = setup.findIndex((row, i) => row.code === 150 && row.values?.includes(name) && setup[i + 1]?.code === 102 && setup[i + 2]?.code === 157);
  if (branch < 0) throw new Error('Missing bounds branch ' + name);
  const branchStart = setup[branch + 2].target;
  const branchEnd = setup.find(row => row.offset >= branchStart && row.code === 153)?.offset;
  if (!branchEnd) throw new Error('Missing bounds branch end ' + name);
  const boundsRows = setup.filter(row => row.offset >= branchStart && row.offset < branchEnd && row.code === 150
    && ['Bounds', 'BoundsCam'].includes(row.values?.[0]));
  const bounds = {};
  for (const row of boundsRows) {
    const [key, height, width, top, left, count, namespace] = row.values;
    if (![height, width, top, left].every(Number.isFinite) || count !== 4 || namespace !== 'flash') throw new Error('Unexpected Rectangle constructor');
    bounds[key === 'Bounds' ? 'bounds' : 'cameraBounds'] = {left, right: left + width, top, bottom: top + height};
  }
  if (!bounds.bounds || !bounds.cameraBounds) throw new Error('Incomplete stage bounds');
  const collision = sprite.placements.filter(p => /^(Fixed|Moving)\d+$/.test(p.name ?? ''));
  const platforms = collision.map(p => {
    if (p.frame !== 1 || !p.matrix) throw new Error('Late collision registration');
    if (sprite.removals.some(r => r.depth === p.depth)) throw new Error('Collision removal requires visibility support');
    const local = localBounds(p.id);
    const updates = sprite.placements.filter(v => v.depth === p.depth && v.matrix);
    const track = updates.map(v => {
      if (v.id !== undefined && v.id !== p.id) throw new Error('Collision symbol replacement');
      const box = transform(local, v.matrix);
      return [v.frame, ...[box[0], box[2], box[1] - box[0], box[3] - box[2]].map(round)];
    });
    const [, x, y, width, height] = track[0];
    if (width <= 0 || height <= 0 || track.some(v => v[3] !== width || v[4] !== height)) throw new Error('Invalid/changing collider size');
    return {id: id === 'rooftop' ? rooftopIds[p.name] : p.name.toLowerCase(), sourceName: p.name,
      symbolId: p.id, depth: p.depth, x, y, width, height, oneWay: p.name.startsWith('Moving'),
      ...(track.length > 1 ? {track: track.map(v => v.slice(0, 3))} : {}),
      evidence: {placementOffset: p.offset, updateCount: updates.length, localBounds: local}};
  });
  const hazards = sprite.placements.filter(p => /^(Boom|Killer)\d+$/.test(p.name ?? '')).map(p=>{
    const box=transform(localBounds(p.id),p.matrix??identity);
    return {id:p.name.toLowerCase(),kind:p.name.startsWith('Boom')?'boom':'wind',x:round(box[0]),y:round(box[2]),width:round(box[1]-box[0]),height:round(box[3]-box[2]),symbolId:p.id,evidence:{placementOffset:p.offset}};
  });
  const spawns = [1, 2, 3, 4].map(i => {
    const p = sprite.placements.find(p => p.name === 'SpawnP' + i);
    if (!p?.matrix || p.frame !== 1) throw new Error('Missing player spawn');
    return {x: p.matrix.tx, y: p.matrix.ty};
  });
  const stageActions = actions.filter(a => a.scope.startsWith(exported.id + ':'));
  if (stageActions.length) throw new Error('Stage has scripted timeline control; inspect before extracting');
  stages[id] = {name, description: descriptions[id], symbolId: exported.id, frameCount: sprite.frames,
    ...bounds, spawns, platforms, hazards, evidence: {exportOffset: exported.offset, setupScope: 'root:frame:51',
      boundsPushOffsets: boundsRows.map(row => row.offset), staticOnly: true}};
}
const result = {source: path.basename(input), sha256: createHash('sha256').update(raw).digest('hex'), fps,
  evidence: {offsets: 'Uncompressed SWF byte offsets, including the 8-byte header.',
    collision: 'Fixed*/Moving* named display-list objects; transformed shape bounds.',
    interpolation: 'Only adjacent authored matrix updates interpolate; missing updates hold; loop after frameCount.',
    limitations: ['Static extraction; no Flash runtime playback/collision verification.']}, stages};
// Keep each authored sample on one line so reviewing the complete tracks stays practical.
const json = JSON.stringify(result, null, 2).replace(/\[\s+(-?\d+(?:\.\d+)?(?:,\s*-?\d+(?:\.\d+)?)*)\s+\]/g, match => match.replace(/\s+/g, ' '));
fs.mkdirSync(path.dirname(output), {recursive: true});
fs.writeFileSync(output, json + '\n');
console.log(JSON.stringify({output, fps, stages: Object.fromEntries(Object.entries(stages).map(([id, s]) =>
  [id, {symbolId: s.symbolId, frames: s.frameCount, platforms: s.platforms.length, spawns: s.spawns.length,
    tracks: s.platforms.filter(p => p.track).map(p => [p.sourceName, p.track.length])}]))}, null, 2));
