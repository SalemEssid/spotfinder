// Step 3 of npm run demo:video. Replays demo-video/run/frames in time with the narration (WebAudio clock) and records
// picture + voice with Chrome's own MediaRecorder into demo-video/SpotFinder-demo.mp4: no external encoder needed.
// Frames are pushed with MediaStreamTrackGenerator because canvas.captureStream gives no frames in headless Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = fileURLToPath(new URL('../../demo-video/', import.meta.url));
const RUN = path.join(OUT, 'run');
const OUTFILE = process.argv[2] || path.join(OUT, 'SpotFinder-demo');
const ORIGIN = 'http://render.local';

const PAGE = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="1920" height="1080"></canvas>
<script>
window.render = async (opts) => {
  const tl = await (await fetch('/timeline.json')).json();
  const { frames } = tl;
  const end = opts.limit ? Math.min(opts.limit, tl.end) : tl.end;
  const timeline = tl.timeline.filter((s) => s.start < end);
  const canvas = document.getElementById('c');
  const g = canvas.getContext('2d');
  const ac = new AudioContext({ sampleRate: 48000 });
  await ac.resume();
  const dest = ac.createMediaStreamDestination();
  const master = ac.createGain(); master.gain.value = 1.0;
  // A gentle compressor evens out the voice.
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3;
  master.connect(comp); comp.connect(dest);
  const buffers = {};
  for (const seg of timeline) {
    const ab = await (await fetch('/audio/' + seg.id + '.wav')).arrayBuffer();
    buffers[seg.id] = await ac.decodeAudioData(ab);
  }
  // Frame cache: decoded ahead of the playhead.
  const cache = new Map();
  const load = (i) => {
    if (i >= frames.length || cache.has(i)) return;
    cache.set(i, fetch('/frames/' + frames[i].name).then((r) => r.blob()).then((b) => createImageBitmap(b)));
  };
  for (let i = 0; i < 150; i++) load(i);
  await Promise.all([...cache.values()]);
  const first = await cache.get(0);
  g.drawImage(first, 0, 0);

  // Frames are pushed to the recorder directly (canvas.captureStream gives no frames in headless Chrome).
  const gen = new MediaStreamTrackGenerator({ kind: 'video' });
  const vw = gen.writable.getWriter();
  const stream = new MediaStream([gen, ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: opts.mime, videoBitsPerSecond: opts.vbps, audioBitsPerSecond: 160000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => (rec.onstop = r));

  const t0 = ac.currentTime + 0.4;
  for (const seg of timeline) {
    const src = ac.createBufferSource(); src.buffer = buffers[seg.id]; src.connect(master); src.start(t0 + seg.start);
  }
  master.gain.setValueAtTime(1, t0 + end - 1.4);
  master.gain.linearRampToValueAtTime(0, t0 + end - 0.1);
  rec.start(1000);

  let idx = 0, drawn = -1, dropped = 0, emitted = -1;
  const tStart = ac.currentTime;
  await new Promise((resolve) => {
    const tick = async () => {
      const t = ac.currentTime - t0;
      if (t >= end) return resolve();
      const fi = Math.floor((ac.currentTime - tStart) * 30);
      while (idx + 1 < frames.length && frames[idx + 1].t <= t) idx++;
      for (let k = idx; k < idx + 90; k++) load(k);
      for (const key of cache.keys()) if (key < idx - 2) { cache.get(key).then((b) => b.close()); cache.delete(key); }
      if (idx !== drawn && t >= 0) {
        const p = cache.get(idx);
        const bmp = await Promise.race([p, new Promise((r) => setTimeout(() => r(null), 25))]);
        if (bmp) { g.drawImage(bmp, 0, 0); drawn = idx; } else dropped++;
      }
      // fade from black at the start, to black at the end
      const a = t < 0.7 ? 1 - Math.max(0, t) / 0.7 : t > end - 1.3 ? (t - (end - 1.3)) / 1.3 : 0;
      if (a > 0) { if (drawn === idx) g.drawImage(await cache.get(idx), 0, 0); g.fillStyle = 'rgba(0,0,0,' + Math.min(1, a) + ')'; g.fillRect(0, 0, 1920, 1080); }
      if (fi > emitted) {
        emitted = fi;
        const vf = new VideoFrame(canvas, { timestamp: Math.round(fi * 1e6 / 30) });
        await vw.write(vf);
        vf.close();
      }
      setTimeout(tick, 5);
    };
    tick();
  });
  rec.stop();
  await stopped;
  const blob = new Blob(chunks, { type: opts.mime });
  const SLICE = 8 * 1024 * 1024;
  for (let off = 0; off < blob.size; off += SLICE) {
    const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result.split(',')[1]); fr.readAsDataURL(blob.slice(off, off + SLICE)); });
    await window.saveChunk(b64);
  }
  return { dropped, frames: frames.length, bytes: blob.size };
};
</script></body></html>`;

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.route(ORIGIN + '/**', async (route) => {
  const p = decodeURIComponent(new URL(route.request().url()).pathname);
  if (p === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
  if (p === '/timeline.json') return route.fulfill({ path: path.join(RUN, 'timeline.json') });
  if (p.startsWith('/frames/'))
    return route.fulfill({
      contentType: 'image/jpeg',
      path: path.join(RUN, 'frames', path.basename(p)),
    });
  if (p.startsWith('/audio/'))
    return route.fulfill({
      contentType: 'audio/wav',
      path: path.join(OUT, 'audio', path.basename(p)),
    });
  return route.fulfill({ status: 404, body: '' });
});
await page.goto(ORIGIN + '/');
const support = await page.evaluate(() =>
  [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
  ].map((m) => [m, MediaRecorder.isTypeSupported(m)]),
);
console.log(support);
const mime = process.env.MIME || (support.find(([, ok]) => ok) || [])[0];
if (process.env.SNAP)
  setTimeout(
    () =>
      page.screenshot({ path: OUTFILE + '-canvas.jpg', type: 'jpeg', quality: 80 }).catch(() => {}),
    Number(process.env.SNAP) * 1000,
  );
const ext = mime.startsWith('video/mp4') ? '.mp4' : '.webm';
const file = OUTFILE + ext;
const out = fs.openSync(file, 'w');
await page.exposeFunction('saveChunk', (b64) => {
  fs.writeSync(out, Buffer.from(b64, 'base64'));
});
const started = Date.now();
const result = await page.evaluate((o) => window.render(o), {
  mime,
  vbps: mime.startsWith('video/mp4') ? 7_000_000 : 6_000_000,
  limit: Number(process.env.LIMIT) || 0,
});
fs.closeSync(out);
await browser.close();
console.log(
  'mime:',
  mime,
  'file:',
  file,
  Math.round(fs.statSync(file).size / 1048576) + ' MB',
  'took',
  ((Date.now() - started) / 1000).toFixed(0) + ' s',
  result,
);
