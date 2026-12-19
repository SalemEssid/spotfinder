// Step 2 of npm run demo:video. The app runs in an iframe inside stage.html (served at the app's origin, so the
// session cookie works), Chrome's screencast frames go to demo-video/run/frames and demo-video/run/timeline.json
// says when each narration line starts. Needs: npm run preview (http://localhost:3000) and the spotfinder-db container.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEGMENTS } from './narration.mjs';

import { chromium } from '@playwright/test';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = fileURLToPath(new URL('../../demo-video/', import.meta.url));
const RUN = path.join(OUT, 'run');
const FR = path.join(RUN, 'frames');
fs.rmSync(RUN, { recursive: true, force: true });
fs.mkdirSync(FR, { recursive: true });

const BASE = 'http://localhost:3000';
const SPOT_ID = 9;
const GAP = 0.4; // seconds of silence after each line
const { durations, engine } = JSON.parse(
  fs.readFileSync(path.join(OUT, 'audio', 'durations.json'), 'utf8'),
);
const SUB = Object.fromEntries(SEGMENTS.map((s) => [s.id, s.sub]));
const STAGE = fs.readFileSync(path.join(DIR, 'stage.html'), 'utf8');
const PHONE = fs.readFileSync(
  new URL('../../docs/screenshots/04-fiche-mobile.png', import.meta.url),
);

function psql(sql) {
  return execFileSync(
    'docker',
    [
      'exec',
      'spotfinder-db',
      'psql',
      '-U',
      'spotfinder',
      '-d',
      'spotfinder',
      '-P',
      'pager=off',
      '-c',
      sql,
    ],
    {
      encoding: 'utf8',
    },
  ).replace(/\s+$/, '');
}
const Q = {
  user: {
    tag: 'users',
    hl: 'demo@',
    sql: `SELECT id, name, email, left(password_hash, 29) || '…' AS password_hash
FROM users WHERE email = 'demo@spotfinder.tn';`,
  },
  reports: {
    tag: 'live_reports',
    hl: 'Compte Démo',
    sql: `SELECT r.id, s.name AS place, u.name AS member, r.occupancy,
       to_char(r.created_at AT TIME ZONE 'Africa/Tunis', 'DD/MM HH24:MI:SS') AS created_at
FROM live_reports r JOIN spots s ON s.id = r.spot_id JOIN users u ON u.id = r.user_id
WHERE r.spot_id = ${SPOT_ID} ORDER BY r.created_at DESC LIMIT 4;`,
  },
  favorites: {
    tag: 'favorites',
    hl: 'Campus El Manar',
    sql: `SELECT f.user_id, f.spot_id, s.name AS place,
       to_char(f.created_at AT TIME ZONE 'Africa/Tunis', 'DD/MM HH24:MI:SS') AS added_at
FROM favorites f JOIN spots s ON s.id = f.spot_id
WHERE f.user_id = 1 ORDER BY f.created_at DESC;`,
  },
  reviews: {
    tag: 'reviews',
    hl: '\\d\\d/\\d\\d \\d\\d:',
    sql: `SELECT id, spot_id, rating_wifi AS wifi, rating_calm AS calm, left(comment, 40) || '…' AS comment,
       to_char(updated_at AT TIME ZONE 'Africa/Tunis', 'DD/MM HH24:MI:SS') AS updated_at
FROM reviews WHERE user_id = 1 ORDER BY id;`,
  },
};

function tablesFor(method, p) {
  if (p === '/api/spots' && method === 'GET')
    return ['spots', 'equipment', 'opening_hours', 'live_reports', 'reviews'];
  if (/^\/api\/spots\/\d+$/.test(p))
    return ['spots', 'equipment', 'opening_hours', 'live_reports', 'reviews', 'favorites'];
  if (/\/reviews$/.test(p) && p.startsWith('/api/spots/')) return ['reviews', 'users'];
  if (/live-reports$/.test(p) || /\/live$/.test(p)) return ['live_reports'];
  if (p.startsWith('/api/auth/')) return ['users'];
  if (p.startsWith('/api/me/favorites')) return ['favorites', 'spots'];
  if (p === '/api/me/reviews') return ['reviews', 'spots'];
  if (p === '/api/me') return ['users', 'favorites', 'reviews', 'live_reports'];
  if (/^\/api\/reviews\/\d+$/.test(p)) return ['reviews'];
  return [];
}
function summarize(method, p, status, reqBody, json) {
  if (method === 'POST' && p === '/api/auth/login')
    return status === 200 ? 'password checked · session cookie set (httpOnly)' : '';
  if (p === '/api/auth/me')
    return json && json.user
      ? 'session valid: ' + json.user.name
      : 'no session yet: `{ user: null }`';
  if (status === 204)
    return method === 'PUT' && p.includes('/favorites/') ? 'saved · nothing to send back' : 'done';
  if (json && json.error) return json.error.message;
  if (method === 'GET' && p === '/api/spots' && Array.isArray(json))
    return json.length + ' places, nearest to SUP’COM first';
  if (method === 'GET' && /^\/api\/spots\/\d+$/.test(p)) return '“' + json.name + '”';
  if (method === 'GET' && /\/reviews$/.test(p) && Array.isArray(json))
    return json.length + ' reviews';
  if (method === 'POST' && /live-reports$/.test(p)) {
    const live = json.liveMeter || json;
    return 'sent `' + reqBody + '` → ≈ ' + live.occupancy + ' %';
  }
  if (method === 'PUT' && /^\/api\/reviews\/\d+$/.test(p))
    return 'ratings + comment saved · `updatedAt` set';
  if (method === 'GET' && p === '/api/me/reviews' && Array.isArray(json))
    return json.length + ' reviews by this member';
  if (method === 'GET' && p === '/api/me') return 'profile and counters';
  return '';
}

// ---------------------------------------------------------------- browser
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  bypassCSP: true,
  locale: 'fr-FR',
  timezoneId: 'Africa/Tunis',
});
const page = await context.newPage();
await page.route(BASE + '/__stage', (r) =>
  r.fulfill({ contentType: 'text/html; charset=utf-8', body: STAGE }),
);
await page.route(BASE + '/__asset/phone.png', (r) =>
  r.fulfill({ contentType: 'image/png', body: PHONE }),
);
await page.goto(BASE + '/__stage', { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
const VOICE = engine === 'piper' ? 'Piper, offline neural text-to-speech' : 'Windows speech engine';
await page.evaluate(
  (v) =>
    window.stage.credit(
      'Narration: synthetic voice (' +
        v +
        '). Screen recorded automatically with Playwright on the production build, with the demo data.',
    ),
  VOICE,
);
const app = page.frameLocator('#app');
const appFrame = () => page.frame({ name: 'app' });
const st = (fn, ...args) =>
  page.evaluate(([f, a]) => window.stage[f](...a), [fn, args]).catch(() => {});

// API calls → side panel
const starts = new Map();
page.on('request', (req) => {
  if (req.url().startsWith(BASE + '/api/')) starts.set(req, Date.now());
});
page.on('response', async (res) => {
  const req = res.request();
  const url = new URL(res.url());
  if (url.origin !== BASE || !url.pathname.startsWith('/api/')) return;
  const ms = Math.max(1, Date.now() - (starts.get(req) ?? Date.now()));
  let json = null;
  try {
    if ((res.headers()['content-type'] || '').includes('json')) json = await res.json();
  } catch {}
  let detail = '';
  try {
    detail = summarize(req.method(), url.pathname, res.status(), req.postData() || '', json);
  } catch {}
  const shown = decodeURIComponent(url.pathname + url.search)
    .replace(/[?&]lat=[^&]*&lng=[^&]*/, '')
    .replace(/\?&/, '?');
  await st('call', {
    method: req.method(),
    path: shown,
    status: res.status(),
    ms,
    detail,
    tables: tablesFor(req.method(), url.pathname),
  });
});
page.on('framenavigated', (f) => {
  if (f.name() === 'app' && f.url().startsWith(BASE)) st('url', f.url(), true);
});

// Warm the browser cache with the map tiles the film shows (the network can be slow), then start clean.
for (const p of ['/explorer?bruit=silencieux', '/explorer?bruit=silencieux&wifi=1']) {
  await appFrame()
    .goto(BASE + p, { waitUntil: 'networkidle', timeout: 90000 })
    .catch(() => {});
  await page.waitForTimeout(2500);
}
await appFrame().goto('about:blank');
await page.waitForTimeout(500);
await st('reset');
// Load the home page now, behind the opening scene, so the browser frame never appears empty.
await appFrame().goto(BASE + '/', { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForTimeout(1500);

// ---------------------------------------------------------------- screencast
const cdp = await context.newCDPSession(page);
const frames = [];
let t0 = null;
let n = 0;
const writes = [];
cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
  const now = Date.now();
  if (t0 === null) t0 = now;
  const name = String(n++).padStart(6, '0') + '.jpg';
  writes.push(fs.promises.writeFile(path.join(FR, name), Buffer.from(data, 'base64')));
  frames.push({ name, t: (now - t0) / 1000 });
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 84,
  maxWidth: 1920,
  maxHeight: 1080,
  everyNthFrame: 1,
});
while (t0 === null) await page.waitForTimeout(20);

// ---------------------------------------------------------------- helpers
const timeline = [];
const wait = (ms) => page.waitForTimeout(ms);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function speak(id, full = false) {
  const start = (Date.now() - t0) / 1000;
  timeline.push({ id, start });
  st('sub', SUB[id], full);
  const ms = (durations[id] + GAP) * 1000;
  return { done: sleep(ms).then(() => st('sub', '')) };
}
let cursor = { x: 980, y: 700 };
async function point(locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  cursor = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  await st('cursor', cursor.x, cursor.y);
  await wait(800);
}
async function click(locator) {
  await point(locator);
  await st('click');
  await wait(140);
  await locator.click();
}
async function zoom(locator, s) {
  const b = await locator.boundingBox();
  await st('hideCursor');
  await st('zoom', { x: b.x, y: b.y, w: b.width, h: b.height }, s);
}
async function unzoom() {
  await st('zoom', null);
  await wait(1100);
}
async function showDb(q) {
  await st('db', {
    sql: q.sql.replace(/\n/g, '\n             '),
    out: psql(q.sql),
    hl: q.hl,
    tag: q.tag,
  });
  await st('tables', [q.tag], 4000);
}
const log = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), m);

// ---------------------------------------------------------------- the film
let s;
try {
  await wait(900);
  log('intro');
  await st('intro', 1);
  await wait(500);
  s = speak('intro1', true);
  await s.done;
  await st('intro', 2);
  s = speak('intro2', true);
  await wait(4200);
  await st('intro', 3);
  await s.done;
  await st('intro', 4);
  s = speak('intro3', true);
  await wait(2200);
  await st('intro', 5);
  await s.done;
  await wait(500);

  log('main');
  await st('intro', 9);
  await st('main', true);
  await st('chapter', '1', 'Home');
  await wait(1400);
  s = speak('layout');
  await st('pulseSide', true);
  await wait(3500);
  await st('pulseSide', false);
  await s.done;
  s = speak('home');
  await st('cursor', 700, 640);
  await s.done;

  log('explorer');
  await st('chapter', '2', 'Explorer');
  s = speak('explorer1');
  await wait(1200);
  await click(app.getByRole('button', { name: 'Rechercher' }));
  await appFrame().waitForURL(/\/explorer/);
  await app.locator('app-spot-card').first().waitFor();
  await s.done;
  s = speak('explorer2');
  await click(app.getByRole('button', { name: 'Wi-Fi rapide' }));
  await appFrame().waitForURL(/wifi=1/);
  await s.done;
  s = speak('explorer3');
  const first = app.locator('app-spot-card').first();
  await point(first);
  await first.hover();
  await s.done;

  log('place');
  await st('chapter', '3', 'Place page');
  s = speak('place');
  await click(app.locator(`app-spot-card h3 a[href="/lieux/${SPOT_ID}"]`));
  await app.getByRole('heading', { level: 1 }).waitFor();
  await s.done;

  log('login');
  await st('chapter', '4', 'Login');
  s = speak('login1');
  await wait(800);
  await click(app.getByRole('button', { name: 'Je suis ici' }));
  await appFrame().waitForURL(/\/connexion/);
  await s.done;
  s = speak('login2');
  const email = app.getByLabel('Adresse e-mail');
  await click(email);
  await email.pressSequentially('demo@spotfinder.tn', { delay: 50 });
  const password = app.getByLabel('Mot de passe', { exact: true });
  await click(password);
  await password.pressSequentially('SpotFinder2026', { delay: 50 });
  await click(app.getByRole('button', { name: 'Se connecter' }));
  await appFrame().waitForURL(new RegExp(`/lieux/${SPOT_ID}`));
  await s.done;
  s = speak('login3');
  await showDb(Q.user);
  await s.done;
  await st('db', null);
  await wait(500);

  log('report');
  await st('chapter', '5', '“Je suis ici”');
  const sheet = app.getByRole('dialog', { name: 'Il y a du monde ici ?' });
  await sheet.waitFor();
  s = speak('report1');
  await wait(1200);
  await click(sheet.getByText('Saturé', { exact: true }));
  await s.done;
  s = speak('report2');
  await click(sheet.getByRole('button', { name: 'Envoyer' }));
  await wait(700);
  await zoom(app.locator('app-live-meter'), 1.55);
  await s.done;
  await unzoom();
  s = speak('report3');
  await showDb(Q.reports);
  await s.done;
  await st('db', null);
  await wait(500);

  log('limit');
  await st('chapter', '6', 'The 15-minute rule');
  s = speak('limit1');
  await zoom(app.getByRole('button', { name: /Signalé/ }), 1.7);
  await s.done;
  await unzoom();
  s = speak('limit2');
  await appFrame().evaluate(
    (id) =>
      fetch(`/api/spots/${id}/live-reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: 'calme' }),
        credentials: 'include',
      }),
    SPOT_ID,
  );
  await s.done;

  log('favourite');
  await st('chapter', '7', 'Favourites');
  s = speak('fav1');
  await click(app.getByRole('button', { name: 'Ajouter aux favoris' }));
  await s.done;
  s = speak('fav2');
  await showDb(Q.favorites);
  await s.done;
  await st('db', null);
  await wait(500);

  log('review');
  await st('chapter', '8', 'Editing a review');
  s = speak('review1');
  await click(app.getByRole('link', { name: 'Mon espace' }));
  await appFrame().waitForURL(/\/compte/);
  await wait(500);
  await click(
    app.getByRole('navigation', { name: 'Espace membre' }).getByRole('link', { name: /avis/i }),
  );
  await app.getByRole('heading', { name: 'Mes avis' }).waitFor();
  await wait(500);
  await click(app.getByRole('button', { name: /^Modifier/ }).first());
  await s.done;
  s = speak('review2');
  const comment = app.locator('app-review-form textarea');
  await comment.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await wait(700);
  await click(comment);
  await comment.fill('');
  await comment.pressSequentially(
    'Mon QG pour réviser : très bon Wi-Fi, et l’étage reste calme jusqu’à midi.',
    { delay: 26 },
  );
  await click(app.getByRole('button', { name: 'Enregistrer les modifications' }));
  await s.done;
  s = speak('review3');
  await showDb(Q.reviews);
  await s.done;
  await st('db', null);
  await wait(400);

  log('outro');
  await st('hideCursor');
  await st('outro', 1);
  await wait(900);
  s = speak('outro1', true);
  await s.done;
  await st('outro', 2);
  s = speak('outro2', true);
  await s.done;
  await st('outro', 3);
  await wait(500);
  s = speak('outro3', true);
  await wait(300); // after the subtitle's own fade-in delay
  await st('sub', ''); // the big "Thanks for watching!" is already on screen
  await s.done;
  await wait(2600);
  log('end');
} catch (error) {
  console.error('FAILED', error);
  await page.screenshot({ path: path.join(RUN, 'failure.png') });
} finally {
  const end = (Date.now() - t0) / 1000;
  await cdp.send('Page.stopScreencast').catch(() => {});
  await Promise.all(writes);
  fs.writeFileSync(
    path.join(RUN, 'timeline.json'),
    JSON.stringify({ end, frames, timeline }, null, 1),
  );
  await browser.close();
  console.log('frames:', frames.length, 'duration:', end.toFixed(1) + ' s');
}
