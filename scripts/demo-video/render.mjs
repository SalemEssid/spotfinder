// Offline assembly, no real-time step: every output frame (exactly 30 fps) is drawn from the recorded frames
// and encoded with Chrome's WebCodecs (H.264), the narration is mixed with an OfflineAudioContext and encoded
// (AAC), then this script writes the MP4 file itself (a small muxer below). Nothing can lag or drift.
// Step 3 of npm run demo:video: writes demo-video/SpotFinder-demo.mp4 (or the path given).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const OUT = fileURLToPath(new URL('../../demo-video/', import.meta.url));
const RUN = path.join(OUT, 'run');
const AUDIO = path.join(OUT, 'audio');
const OUTFILE = process.argv[2] || path.join(OUT, 'SpotFinder-demo.mp4');
const FPS = 30;
const W = 1920;
const H = 1080;

const PAGE = `<!doctype html><html><body style="margin:0;background:#000"><canvas id="c" width="${W}" height="${H}"></canvas>
<script>
window.encodeAll = async ({ fps, lead, vbps, limit }) => {
  const tl = await (await fetch('/timeline.json')).json();
  const end = limit ? Math.min(limit, tl.end) : tl.end;
  const total = end + lead;

  // ---- audio: the lines mixed offline, then AAC
  const sr = 48000;
  const oac = new OfflineAudioContext(1, Math.ceil(total * sr), sr);
  const master = oac.createGain();
  const comp = oac.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3;
  master.connect(comp); comp.connect(oac.destination);
  for (const seg of tl.timeline.filter((s) => s.start < end)) {
    const buf = await oac.decodeAudioData(await (await fetch('/audio/' + seg.id + '.wav')).arrayBuffer());
    const src = oac.createBufferSource(); src.buffer = buf; src.connect(master); src.start(lead + seg.start);
  }
  master.gain.setValueAtTime(0.7, 0); // headroom: voice engines normalise every line to full scale
  master.gain.setValueAtTime(0.7, Math.max(0, total - 1.5));
  master.gain.linearRampToValueAtTime(0, total - 0.1);
  const mixed = await oac.startRendering();
  const aChunks = []; let aDesc = null;
  const ae = new AudioEncoder({
    output: (c, m) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); aChunks.push({ ts: c.timestamp, data: b });
      if (m && m.decoderConfig && m.decoderConfig.description) aDesc = Array.from(new Uint8Array(m.decoderConfig.description)); },
    error: (e) => { window.__err = 'audio: ' + e; },
  });
  ae.configure({ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: 1, bitrate: 160000 });
  const pcm = mixed.getChannelData(0);
  for (let off = 0; off < pcm.length; off += 4800) {
    const n = Math.min(4800, pcm.length - off);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((off / sr) * 1e6), data: pcm.slice(off, off + n) });
    ae.encode(ad); ad.close();
  }
  await ae.flush();

  // ---- video: one frame every 1/fps s, drawn from the recording, then H.264
  const vChunks = []; let vDesc = null;
  const ve = new VideoEncoder({
    output: (c, m) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); vChunks.push({ ts: c.timestamp, key: c.type === 'key', data: b });
      if (m && m.decoderConfig && m.decoderConfig.description) vDesc = Array.from(new Uint8Array(m.decoderConfig.description)); },
    error: (e) => { window.__err = 'video: ' + e; },
  });
  ve.configure({ codec: 'avc1.640028', width: ${W}, height: ${H}, bitrate: vbps, framerate: fps, latencyMode: 'realtime', avc: { format: 'avc' } });
  const g = document.getElementById('c').getContext('2d');
  const frames = tl.frames;
  const cache = new Map();
  const load = (i) => { if (i < frames.length && !cache.has(i)) cache.set(i, fetch('/frames/' + frames[i].name).then((r) => r.blob()).then((b) => createImageBitmap(b))); };
  const N = Math.ceil(total * fps);
  let idx = 0, drawn = -1;
  for (let k = 0; k < N; k++) {
    const t = k / fps - lead;
    while (idx + 1 < frames.length && frames[idx + 1].t <= t) idx++;
    for (let j = idx; j < idx + 48; j++) load(j);
    for (const key of [...cache.keys()]) if (key < idx) { cache.get(key).then((b) => b.close()); cache.delete(key); }
    const a = t < 0 ? 1 : t < 0.7 ? 1 - t / 0.7 : t > end - 1.3 ? Math.min(1, (t - (end - 1.3)) / 1.2) : 0;
    if (idx !== drawn || a > 0) {
      g.drawImage(await cache.get(idx), 0, 0);
      drawn = idx;
      if (a > 0) { g.fillStyle = 'rgba(0,0,0,' + a + ')'; g.fillRect(0, 0, ${W}, ${H}); drawn = -1; }
    }
    const vf = new VideoFrame(document.getElementById('c'), { timestamp: Math.round((k * 1e6) / fps), duration: Math.round(1e6 / fps) });
    ve.encode(vf, { keyFrame: k % (fps * 2) === 0 });
    vf.close();
    while (ve.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 1));
    if (k % 600 === 0) await window.progress(k, N);
  }
  await ve.flush();
  if (window.__err) throw new Error(window.__err);

  // ---- hand the samples to Node: one binary blob + an index
  const all = [...vChunks.map((c) => c.data), ...aChunks.map((c) => c.data)];
  const blob = new Blob(all);
  for (let off = 0; off < blob.size; off += 8 * 1024 * 1024) {
    const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result.split(',')[1]); fr.readAsDataURL(blob.slice(off, off + 8 * 1024 * 1024)); });
    await window.saveBytes(b64);
  }
  return { vDesc, aDesc, sr, v: vChunks.map((c) => [c.ts, c.data.byteLength, c.key ? 1 : 0]), a: aChunks.map((c) => [c.ts, c.data.byteLength]) };
};
</script></body></html>`;

// ---------------------------------------------------------------- local server for frames and audio
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const send = (file, type) =>
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': type });
      res.end(data);
    });
  if (p === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(PAGE);
  }
  if (p === '/timeline.json') return send(path.join(RUN, 'timeline.json'), 'application/json');
  if (p.startsWith('/frames/'))
    return send(path.join(RUN, 'frames', path.basename(p)), 'image/jpeg');
  if (p.startsWith('/audio/')) return send(path.join(AUDIO, path.basename(p)), 'audio/wav');
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
const samplesFile = OUTFILE + '.samples';
const out = fs.openSync(samplesFile, 'w');
await page.exposeFunction('saveBytes', (b64) => {
  fs.writeSync(out, Buffer.from(b64, 'base64'));
});
await page.exposeFunction('progress', (k, n) => console.log('  encoded', k, '/', n));
await page.goto('http://localhost:' + server.address().port + '/');
const started = Date.now();
const meta = await page.evaluate((o) => window.encodeAll(o), {
  fps: FPS,
  lead: 0.4,
  vbps: 9_000_000,
  limit: Number(process.env.LIMIT) || 0,
});
fs.closeSync(out);
await browser.close();
server.close();
console.log(
  'encoded in',
  ((Date.now() - started) / 1000).toFixed(0) + ' s:',
  meta.v.length,
  'video frames,',
  meta.a.length,
  'audio frames',
);

// ---------------------------------------------------------------- MP4 writer
const samples = fs.readFileSync(samplesFile);
const u8 = (n) => Buffer.from([n & 255]);
const u16 = (n) => {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n & 0xffff);
  return b;
};
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};
const box = (type, ...parts) => {
  const body = Buffer.concat(parts.flat());
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'ascii'), body]);
};
const full = (type, version, flags, ...parts) =>
  box(
    type,
    u8(version),
    Buffer.from([(flags >> 16) & 255, (flags >> 8) & 255, flags & 255]),
    ...parts,
  );
const matrix = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32);
const desc = (tag, body) => Buffer.concat([u8(tag), u8(body.length), body]);

// sample list, interleaved by time
let src = 0;
const vs = meta.v.map(([ts, size, key]) => {
  const s = { kind: 'v', ts, size, key, src };
  src += size;
  return s;
});
const as = meta.a.map(([ts, size]) => {
  const s = { kind: 'a', ts, size, src };
  src += size;
  return s;
});
for (let i = 1; i < vs.length; i++)
  if (vs[i].ts <= vs[i - 1].ts)
    throw new Error('video timestamps out of order (B-frames?) at ' + i);
const order = [...vs, ...as].sort((x, y) => x.ts - y.ts || (x.kind === 'v' ? -1 : 1));

const VTS = FPS * 1000; // video timescale: each frame lasts 1000 units
const vDur = vs.length * 1000;
const aDur = as.length * 1024;
const durMs = Math.round(Math.max(vDur / VTS, aDur / meta.sr) * 1000);

function moov(offsets) {
  const vOff = vs.map((s) => offsets.get(s));
  const aOff = as.map((s) => offsets.get(s));
  const stbl = (stsd, stts, extra, sizes, offs) =>
    box(
      'stbl',
      stsd,
      stts,
      ...extra,
      full('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)),
      full('stsz', 0, 0, u32(0), u32(sizes.length), ...sizes.map(u32)),
      full('stco', 0, 0, u32(offs.length), ...offs.map(u32)),
    );
  const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
  const avc1 = box(
    'avc1',
    Buffer.alloc(6),
    u16(1),
    u16(0),
    u16(0),
    Buffer.alloc(12),
    u16(W),
    u16(H),
    u32(0x00480000),
    u32(0x00480000),
    u32(0),
    u16(1),
    Buffer.alloc(32),
    u16(0x18),
    u16(0xffff),
    box('avcC', Buffer.from(meta.vDesc)),
  );
  const asc = Buffer.from(meta.aDesc || [0x11, 0x88]);
  const esds = full(
    'esds',
    0,
    0,
    desc(
      3,
      Buffer.concat([
        u16(2),
        u8(0),
        desc(
          4,
          Buffer.concat([
            u8(0x40),
            u8(0x15),
            Buffer.from([0, 0, 0]),
            u32(160000),
            u32(160000),
            desc(5, asc),
          ]),
        ),
        desc(6, Buffer.from([2])),
      ]),
    ),
  );
  const mp4a = box(
    'mp4a',
    Buffer.alloc(6),
    u16(1),
    Buffer.alloc(8),
    u16(1),
    u16(16),
    u16(0),
    u16(0),
    u32(meta.sr * 65536),
    esds,
  );
  const keys = vs.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
  const vtrak = box(
    'trak',
    full(
      'tkhd',
      0,
      3,
      u32(0),
      u32(0),
      u32(1),
      u32(0),
      u32(durMs),
      Buffer.alloc(8),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      ...matrix,
      u32(W * 65536),
      u32(H * 65536),
    ),
    box(
      'mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(VTS), u32(vDur), u16(0x55c4), u16(0)),
      full(
        'hdlr',
        0,
        0,
        u32(0),
        Buffer.from('vide'),
        Buffer.alloc(12),
        Buffer.from('SpotFinder video\0'),
      ),
      box(
        'minf',
        full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)),
        dinf,
        stbl(
          full('stsd', 0, 0, u32(1), avc1),
          full('stts', 0, 0, u32(1), u32(vs.length), u32(1000)),
          [full('stss', 0, 0, u32(keys.length), ...keys.map(u32))],
          vs.map((s) => s.size),
          vOff,
        ),
      ),
    ),
  );
  const atrak = box(
    'trak',
    full(
      'tkhd',
      0,
      3,
      u32(0),
      u32(0),
      u32(2),
      u32(0),
      u32(durMs),
      Buffer.alloc(8),
      u16(0),
      u16(1),
      u16(0x0100),
      u16(0),
      ...matrix,
      u32(0),
      u32(0),
    ),
    box(
      'mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(meta.sr), u32(aDur), u16(0x55c4), u16(0)),
      full(
        'hdlr',
        0,
        0,
        u32(0),
        Buffer.from('soun'),
        Buffer.alloc(12),
        Buffer.from('SpotFinder narration\0'),
      ),
      box(
        'minf',
        full('smhd', 0, 0, u16(0), u16(0)),
        dinf,
        stbl(
          full('stsd', 0, 0, u32(1), mp4a),
          full('stts', 0, 0, u32(1), u32(as.length), u32(1024)),
          [],
          as.map((s) => s.size),
          aOff,
        ),
      ),
    ),
  );
  return box(
    'moov',
    full(
      'mvhd',
      0,
      0,
      u32(0),
      u32(0),
      u32(1000),
      u32(durMs),
      u32(0x00010000),
      u16(0x0100),
      Buffer.alloc(10),
      ...matrix,
      Buffer.alloc(24),
      u32(3),
    ),
    vtrak,
    atrak,
  );
}

const ftyp = box('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomiso2avc1mp41'));
// moov goes first (fast start): its size does not depend on the offset values, so build it twice.
const zero = new Map(order.map((s) => [s, 0]));
const moovSize = moov(zero).length;
const offsets = new Map();
let pos = ftyp.length + moovSize + 8;
for (const s of order) {
  offsets.set(s, pos);
  pos += s.size;
}
const fd = fs.openSync(OUTFILE, 'w');
fs.writeSync(fd, ftyp);
fs.writeSync(fd, moov(offsets));
fs.writeSync(fd, u32(8 + (pos - ftyp.length - moovSize - 8)));
fs.writeSync(fd, Buffer.from('mdat'));
for (const s of order) fs.writeSync(fd, samples, s.src, s.size);
fs.closeSync(fd);
fs.unlinkSync(samplesFile);
console.log(
  'wrote',
  OUTFILE,
  (fs.statSync(OUTFILE).size / 1048576).toFixed(1) + ' MB,',
  (durMs / 1000).toFixed(1) + ' s',
);
