// Records the demo video for the final delivery (1280×720 WebM, about 2 min 30 s).
// On screen: the real app, a caption per step, a card for every API call the page makes
// (front end → back end), and the matching rows read live from PostgreSQL with psql (back end → database).
//
//   npm run db:reset       (clean demo data: the video logs in, reports, adds a favourite, edits a review)
//   npm run preview        (in another terminal: production build on http://localhost:3000)
//   npm run demo:video     (writes demo-video/SpotFinder-demo-Group6.webm, plus frames/ to check it)
//   npm run db:reset       (afterwards, to put the demo data back)
//
// The overlay is injected by Playwright only into this recording; the app itself is unchanged.
// Needs Docker (psql runs inside the spotfinder-db container) and Chrome.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const BASE = 'http://localhost:3000';
const OUT = process.argv[2] ?? fileURLToPath(new URL('../demo-video/', import.meta.url));
const SPOT_ID = 9; // Bibliothèque du Campus El Manar: quiet, fast Wi-Fi, not yet a favourite of the demo account
const W = 1280;
const H = 720;

// ---------------------------------------------------------------- database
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
    { encoding: 'utf8' },
  ).replace(/\s+$/, '');
}

const Q = {
  user: `SELECT id, name, email, left(password_hash, 24) || '…' AS password_hash
FROM users WHERE email = 'demo@spotfinder.tn';`,
  reports: `SELECT r.id, s.name AS place, u.name AS member, r.occupancy,
       to_char(r.created_at AT TIME ZONE 'Africa/Tunis', 'DD/MM HH24:MI:SS') AS created_at
FROM live_reports r JOIN spots s ON s.id = r.spot_id JOIN users u ON u.id = r.user_id
WHERE r.spot_id = ${SPOT_ID} ORDER BY r.created_at DESC LIMIT 4;`,
  favorites: `SELECT f.spot_id, s.name AS place,
       to_char(f.created_at AT TIME ZONE 'Africa/Tunis', 'HH24:MI:SS') AS added_at
FROM favorites f JOIN spots s ON s.id = f.spot_id
WHERE f.user_id = 1 ORDER BY f.created_at DESC;`,
  reviews: `SELECT id, spot_id, rating_wifi AS wifi, rating_calm AS calm, left(comment, 40) || '…' AS comment,
       to_char(updated_at AT TIME ZONE 'Africa/Tunis', 'DD/MM HH24:MI:SS') AS updated_at
FROM reviews WHERE user_id = 1 ORDER BY id;`,
};

// ---------------------------------------------------------------- overlay (runs in every app page)
const OVERLAY = String.raw`(() => {
  if (location.origin !== '${BASE}' || window.__demo) return;
  const css = ${'`'}
  #demo-root { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; font-family: 'DM Sans', 'Segoe UI', sans-serif; }
  #demo-root * { box-sizing: border-box; }
  .d-cap { position: absolute; left: 24px; bottom: 24px; max-width: 660px; background: rgba(14, 28, 31, 0.95); color: #F6F4EE;
    border-radius: 14px; padding: 14px 18px 15px; box-shadow: 0 12px 32px rgba(0,0,0,.28); }
  .d-cap .st { font: 700 13px/1.2 'Space Grotesk', 'Segoe UI', sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #7FD1C3; margin-bottom: 6px; }
  .d-cap .tx { font-size: 17px; line-height: 1.45; }
  .d-cap code, .d-call code { font-family: Consolas, 'Cascadia Mono', monospace; font-size: .92em; color: #7FD1C3; }
  .d-calls { position: absolute; width: 410px; display: flex; flex-direction: column; gap: 8px; }
  .d-calls.tr { right: 20px; top: 84px; } .d-calls.tl { left: 20px; top: 132px; } .d-calls.mr { right: 20px; top: 252px; }
  .d-calls .hd { align-self: flex-start; font: 700 12px/1 'Space Grotesk', 'Segoe UI', sans-serif; letter-spacing: .08em; text-transform: uppercase;
    color: #0F5A55; background: #D7EDE8; border-radius: 999px; padding: 6px 11px; box-shadow: 0 4px 14px rgba(0,0,0,.12); }
  .d-call { background: rgba(14, 28, 31, 0.95); color: #E7EFED; border-radius: 10px; padding: 9px 12px; border-left: 4px solid #7FD1C3;
    font: 13px/1.45 Consolas, 'Cascadia Mono', monospace; box-shadow: 0 8px 22px rgba(0,0,0,.22); animation: d-in .35s ease-out; }
  .d-call.err { border-left-color: #F2A15A; }
  .d-call .row { display: flex; gap: 8px; align-items: baseline; }
  .d-call .m { color: #7FD1C3; font-weight: 700; } .d-call.err .m { color: #F6C08E; }
  .d-call .p { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .d-call .s { font-weight: 700; padding: 0 7px; border-radius: 6px; background: #1B3B3A; color: #A8E3D8; }
  .d-call.err .s { background: #3B2716; color: #F6C08E; }
  .d-call .t { color: #A9BAB8; }
  .d-call .x { color: #B9C8C5; font-family: 'DM Sans', 'Segoe UI', sans-serif; font-size: 13px; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .d-back { position: absolute; inset: 0; background: rgba(8, 18, 20, .5); }
  .d-db { position: absolute; left: 50%; top: 44%; transform: translate(-50%, -50%); width: 1000px; max-width: calc(100vw - 40px);
    background: #0B1719; color: #E7EFED; border-radius: 14px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.45); animation: d-in .35s ease-out; }
  .d-db .bar { display: flex; align-items: center; gap: 8px; background: #172A2E; padding: 10px 14px; font: 600 13px 'DM Sans', 'Segoe UI', sans-serif; color: #B9C8C5; }
  .d-db .bar i { width: 11px; height: 11px; border-radius: 50%; background: #2E4A50; display: inline-block; }
  .d-db .bar b { color: #E7EFED; margin-left: 6px; }
  .d-db pre { margin: 0; padding: 16px 18px 18px; font: 14px/1.5 Consolas, 'Cascadia Mono', monospace; white-space: pre; overflow: hidden; }
  .d-db .q { color: #7FD1C3; }
  .d-cur { position: absolute; width: 24px; height: 24px; margin: -12px 0 0 -12px; border-radius: 50%; background: rgba(224,122,31,.32);
    border: 2px solid #E07A1F; box-shadow: 0 0 0 4px rgba(255,255,255,.55); }
  .d-cur.anim { transition: left .65s cubic-bezier(.3,.7,.3,1), top .65s cubic-bezier(.3,.7,.3,1); }
  .d-cur.pulse::after { content: ''; position: absolute; inset: -12px; border-radius: 50%; border: 3px solid #E07A1F; animation: d-pulse .5s ease-out forwards; }
  @keyframes d-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
  .d-db { animation-name: d-in-c; } @keyframes d-in-c { from { opacity: 0; transform: translate(-50%, -46%); } to { opacity: 1; transform: translate(-50%, -50%); } }
  @keyframes d-pulse { from { opacity: 1; transform: scale(.4); } to { opacity: 0; transform: scale(1.4); } }
  ${'`'};
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const fmt = (s) => esc(s).replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>');
  let root, cap, calls, dbBack, db, cur, lastCap = '', lastDb = '';
  function ensure() {
    if (root && root.isConnected) return;
    const style = document.createElement('style'); style.textContent = css;
    root = document.createElement('div'); root.id = 'demo-root';
    calls = document.createElement('div'); calls.className = 'd-calls tr';
    calls.innerHTML = '<div class="hd">Front end → API</div>';
    dbBack = document.createElement('div'); dbBack.className = 'd-back'; dbBack.style.display = 'none';
    db = document.createElement('div'); db.className = 'd-db'; db.style.display = 'none';
    cap = document.createElement('div'); cap.className = 'd-cap'; cap.style.display = 'none';
    cur = document.createElement('div'); cur.className = 'd-cur';
    root.append(style, calls, dbBack, db, cap, cur);
    document.documentElement.appendChild(root);
    lastCap = ''; lastDb = '';
  }
  function callEl(c) {
    const el = document.createElement('div');
    el.className = 'd-call' + (c.status >= 400 ? ' err' : ''); el.dataset.id = c.id;
    el.innerHTML = '<div class="row"><span class="m">' + esc(c.method) + '</span><span class="p">' + esc(c.path) +
      '</span><span class="s">' + c.status + '</span><span class="t">' + c.ms + ' ms</span></div>' +
      (c.detail ? '<div class="x">' + fmt(c.detail) + '</div>' : '');
    return el;
  }
  window.__demo = {
    render(s) {
      ensure();
      const k = s.step + '|' + s.caption;
      if (k !== lastCap) {
        lastCap = k;
        cap.style.display = s.caption ? '' : 'none';
        cap.innerHTML = '<div class="st">' + esc(s.step) + '</div><div class="tx">' + fmt(s.caption) + '</div>';
      }
      calls.className = 'd-calls ' + s.dock;
      calls.style.display = s.calls.length && !s.hideCalls ? '' : 'none';
      const ids = new Set(s.calls.map((c) => String(c.id)));
      for (const el of [...calls.querySelectorAll('.d-call')]) if (!ids.has(el.dataset.id)) el.remove();
      for (const c of s.calls) if (!calls.querySelector('[data-id="' + c.id + '"]')) calls.appendChild(callEl(c));
      const dk = s.db ? s.db.sql + s.db.out : '';
      if (dk !== lastDb) {
        lastDb = dk;
        db.style.display = dbBack.style.display = s.db ? '' : 'none';
        if (s.db) db.innerHTML = '<div class="bar"><i></i><i></i><i></i><b>PostgreSQL 17 · psql</b>' +
          '<span>live query on the spotfinder database</span></div><pre><span class="q">spotfinder=# ' + esc(s.db.sql) +
          '</span>\n\n' + esc(s.db.out) + '</pre>';
      }
      const first = !cur.classList.contains('anim');
      cur.style.left = s.cursor.x + 'px'; cur.style.top = s.cursor.y + 'px';
      cur.style.display = s.cursor.hidden ? 'none' : '';
      if (first) requestAnimationFrame(() => cur.classList.add('anim'));
    },
    pulse() { cur.classList.remove('pulse'); void cur.offsetWidth; cur.classList.add('pulse'); },
  };
})();`;

// ---------------------------------------------------------------- state and helpers
const state = {
  step: '',
  caption: '',
  dock: 'tr',
  calls: [],
  db: null,
  hideCalls: false,
  cursor: { x: W / 2, y: H / 2, hidden: false },
};
let seq = 0;
let page;

async function sync() {
  try {
    await page.evaluate((s) => window.__demo && window.__demo.render(s), state);
  } catch {
    /* page navigating */
  }
}
const wait = (ms) => page.waitForTimeout(ms);
async function say(step, caption, dock) {
  state.step = step;
  state.caption = caption;
  if (dock) state.dock = dock;
  await sync();
}
async function point(locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  state.cursor = {
    ...state.cursor,
    x: Math.round(b.x + b.width / 2),
    y: Math.round(b.y + b.height / 2),
    hidden: false,
  };
  await sync();
  await wait(750);
}
async function click(locator) {
  await point(locator);
  try {
    await page.evaluate(() => window.__demo && window.__demo.pulse());
  } catch {}
  await wait(150);
  await locator.click();
}
let snapN = 0;
async function snap(name) {
  fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true });
  await page.screenshot({
    path: path.join(OUT, 'frames', `${String(++snapN).padStart(2, '0')}-${name}.png`),
  });
}
async function showDb(sql, ms) {
  state.db = { sql: sql.replace(/\n/g, '\n             '), out: psql(sql) };
  state.hideCalls = true;
  await sync();
  await wait(1200);
  await snap('db');
  await wait(ms - 1200);
  state.db = null;
  state.hideCalls = false;
  await sync();
}
async function card(html, ms) {
  state.calls = [];
  // setContent keeps the current URL: leave the app first, or its overlay would stay on the card.
  await page.goto('about:blank');
  await page.setContent(html, { waitUntil: 'load' });
  await wait(1500);
  await snap('card');
  await wait(ms - 1500);
}

function summarize(method, p, status, reqBody, json) {
  if (method === 'POST' && p === '/api/auth/login')
    return 'sent `{ email, password }` · answer sets an httpOnly session cookie';
  if (p === '/api/auth/me')
    return json && json.user
      ? 'session cookie valid: ' + json.user.name
      : 'no session yet: `{ user: null }`';
  if (status === 204)
    return method === 'PUT' && p.includes('/favorites/')
      ? 'saved: no content to send back'
      : 'done';
  if (json && json.error) return json.error.message;
  if (method === 'GET' && p === '/api/spots' && Array.isArray(json))
    return json.length + ' places, sorted by distance from SUP’COM';
  if (method === 'GET' && /^\/api\/spots\/\d+$/.test(p))
    return '“' + json.name + '”: details, hours, equipment, ratings';
  if (/\/live$/.test(p))
    return '≈ ' + json.occupancy + ' % · ' + json.level + ' · ' + json.reportCount + ' reports';
  if (method === 'GET' && /\/reviews$/.test(p) && Array.isArray(json))
    return json.length + ' reviews';
  if (method === 'POST' && /live-reports$/.test(p)) {
    const live = json.liveMeter || json;
    return 'sent `' + reqBody + '` · new estimate ≈ ' + live.occupancy + ' %';
  }
  if (method === 'PUT' && /^\/api\/reviews\/\d+$/.test(p))
    return (
      'sent ratings + comment · `updatedAt` = ' +
      new Date(json.updatedAt).toLocaleTimeString('fr-FR')
    );
  if (method === 'GET' && p === '/api/me/reviews' && Array.isArray(json))
    return json.length + ' reviews by this member';
  if (method === 'GET' && p === '/api/me/favorites' && Array.isArray(json))
    return json.length + ' favourites';
  if (method === 'GET' && p === '/api/me') return 'profile and counters';
  return '';
}

// ---------------------------------------------------------------- cards
const FONT =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Space+Grotesk:wght@500;700&display=swap">';
const CARD_CSS = `<style>
  html,body{margin:0;height:100%;background:#172A2E;color:#F6F4EE;font-family:'DM Sans','Segoe UI',sans-serif}
  .c{height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 110px;gap:18px;box-sizing:border-box}
  .e{font:700 15px 'Space Grotesk','Segoe UI',sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#7FD1C3}
  h1{font:700 88px/1 'Space Grotesk','Segoe UI',sans-serif;margin:0;letter-spacing:-.02em}
  h2{font:700 44px/1.15 'Space Grotesk','Segoe UI',sans-serif;margin:0}
  p{margin:0;font-size:22px;line-height:1.5;color:#B9C8C5;max-width:900px}
  .row{display:flex;align-items:center;gap:18px;margin-top:18px}
  .box{border:2px solid #2E4A50;border-radius:16px;padding:18px 22px;min-width:250px}
  .box b{display:block;font:700 22px 'Space Grotesk','Segoe UI',sans-serif;color:#F6F4EE}
  .box span{font-size:17px;color:#B9C8C5}
  .arr{font:700 30px 'Segoe UI',sans-serif;color:#7FD1C3}
  ul{margin:8px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:12px}
  li{font-size:20px;color:#B9C8C5;display:flex;gap:14px;align-items:center}
  li .k{display:inline-block;min-width:150px;font:700 14px 'Space Grotesk','Segoe UI',sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#7FD1C3}
  .m{color:#F6F4EE}
</style>`;

const TITLE = `${FONT}${CARD_CSS}<div class="c">
  <div class="e">Projet Web · SUP’COM · Group 6</div>
  <h1>SpotFinder</h1>
  <p class="m" style="font-size:28px">Find a place to work, right now.</p>
  <p>A demo of the final version: the Angular front end, the Express API and the PostgreSQL database working together.</p>
  <p style="font-size:18px;margin-top:10px">Salem Essid · Hajer Kammoun</p>
</div>`;

const HOWTO = `${FONT}${CARD_CSS}<div class="c">
  <div class="e">How the app is built</div>
  <div class="row">
    <div class="box"><b>Front end</b><span>Angular 22 in the browser</span></div><div class="arr">⇄</div>
    <div class="box"><b>Back end</b><span>Express 5 REST API, /api/*</span></div><div class="arr">⇄</div>
    <div class="box"><b>Database</b><span>PostgreSQL 17</span></div>
  </div>
  <ul style="margin-top:34px">
    <li><span class="k">Light cards</span>every request the page sends to the API, with its status, time and answer</li>
    <li><span class="k">Dark panel</span>the rows in the database, read live with psql after each action</li>
    <li><span class="k">Orange dot</span>where we click</li>
  </ul>
</div>`;

const END = `${FONT}${CARD_CSS}<div class="c">
  <div class="e">Summary</div>
  <h2>Every screen comes from the API.<br>Every action is saved in PostgreSQL.</h2>
  <ul>
    <li><span class="k">Back end</span>22 REST endpoints · Zod validation · JWT in an httpOnly cookie · bcrypt</li>
    <li><span class="k">Database</span>8 tables · constraints and indexes · 15-minute rule enforced on the server</li>
    <li><span class="k">Quality</span>168 automated tests · 5 browsers · Lighthouse desktop 94–100</li>
    <li><span class="k">Source</span>github.com/SalemEssid/spotfinder</li>
  </ul>
  <p style="font-size:18px;margin-top:14px">Group 6 · Salem Essid · Hajer Kammoun · Projet Web, SUP’COM</p>
</div>`;

// ---------------------------------------------------------------- recording
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: W, height: H },
  bypassCSP: true, // lets the overlay add its own <style> to the page
  recordVideo: { dir: OUT, size: { width: W, height: H } },
  locale: 'fr-FR',
  timezoneId: 'Africa/Tunis',
});
await context.addInitScript(OVERLAY);
page = await context.newPage();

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
  state.calls.push({
    id: ++seq,
    method: req.method(),
    path: decodeURIComponent(url.pathname + url.search),
    status: res.status(),
    ms,
    detail,
  });
  state.calls = state.calls.slice(-3);
  await sync();
});
page.on('load', () => {
  sync();
});

const log = (m) => console.log(new Date().toISOString().slice(11, 19), m);

try {
  log('title');
  await card(TITLE, 5500);
  await card(HOWTO, 9000);

  // 1 · Home
  log('home');
  state.cursor = { x: 640, y: 360, hidden: false };
  state.calls = [];
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await say(
    '1 / 8 · Home',
    'Places near SUP’COM, each with its crowd level right now. The page gets them from the API with `GET /api/spots`.',
    'tr',
  );
  await wait(3000);
  await snap('home');
  await wait(3500);

  // 2 · Explorer
  log('explorer');
  await say(
    '2 / 8 · Explorer',
    '“Silencieux” is already selected. One click on “Rechercher” opens the Explorer, with the filter in the URL.',
    'mr',
  );
  await click(page.getByRole('button', { name: 'Rechercher' }));
  await page.waitForURL(/\/explorer/);
  await page.locator('app-spot-card').first().waitFor();
  await wait(3500);
  await say(
    '2 / 8 · Explorer',
    'Each filter changes the URL and sends a new `GET /api/spots` request. The list and the map follow. Here: quiet places with fast Wi-Fi.',
  );
  await click(page.getByRole('button', { name: 'Wi-Fi rapide' }));
  await page.waitForURL(/wifi=1/);
  await wait(3500);
  const target = page.locator(`app-spot-card h3 a[href="/lieux/${SPOT_ID}"]`);
  await say(
    '2 / 8 · Explorer',
    'Hovering a card highlights its pin on the map. The list is always there as an alternative to the map.',
  );
  await point(page.locator('app-spot-card').first());
  await page.locator('app-spot-card').first().hover();
  await wait(1500);
  await snap('explorer');
  await wait(1500);

  // 3 · Place page
  log('place');
  await say(
    '3 / 8 · Place page',
    'The place page asks the API for the place and its reviews. The Live Meter estimate is computed on the server from the recent reports.',
    'tl',
  );
  await click(target);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await wait(3000);
  await snap('place');
  await wait(4000);

  // 4 · Login, reached from "Je suis ici"
  log('login');
  await say(
    '4 / 8 · Login',
    'Reporting the crowd level needs an account. “Je suis ici” sends us to the login page, and will bring us back.',
    'tr',
  );
  await click(page.getByRole('button', { name: 'Je suis ici' }));
  await page.waitForURL(/\/connexion/);
  await wait(2000);
  await say(
    '4 / 8 · Login',
    'The API compares the password with its bcrypt hash, then opens the session: a JWT in an httpOnly cookie that scripts cannot read.',
  );
  const email = page.getByLabel('Adresse e-mail');
  await click(email);
  await email.pressSequentially('demo@spotfinder.tn', { delay: 45 });
  const password = page.getByLabel('Mot de passe', { exact: true });
  await click(password);
  await password.pressSequentially('SpotFinder2026', { delay: 45 });
  await wait(400);
  await snap('login');
  await click(page.getByRole('button', { name: 'Se connecter' }));
  await page.waitForURL(new RegExp(`/lieux/${SPOT_ID}`));
  await wait(2500);
  await say(
    '4 / 8 · Login',
    'In the database, the password itself is never stored: only its bcrypt hash.',
  );
  await showDb(Q.user, 6500);

  // 5 · Je suis ici
  log('report');
  const sheet = page.getByRole('dialog', { name: 'Il y a du monde ici ?' });
  await sheet.waitFor();
  await say(
    '5 / 8 · “Je suis ici”',
    'Back on the place page, the sheet opens by itself. We report that the place is packed: “Saturé”.',
    'tl',
  );
  await wait(1500);
  await click(sheet.getByText('Saturé', { exact: true }));
  await wait(500);
  await snap('sheet');
  await click(sheet.getByRole('button', { name: 'Envoyer' }));
  await say(
    '5 / 8 · “Je suis ici”',
    'The meter moves at once on screen (optimistic update). The server saves the report and answers with the new estimate.',
  );
  await wait(2500);
  await snap('reported');
  await wait(3000);
  await say(
    '5 / 8 · “Je suis ici”',
    'The report is a new row in `live_reports` (Saturé = 85 %). The estimate weights every report by its age: exp(−age / 30 min).',
  );
  await showDb(Q.reports, 8000);

  // 6 · 15-minute rule
  log('rate limit');
  await say(
    '6 / 8 · The 15-minute rule',
    'One report per person and place every 15 minutes. The button now says when the next one is allowed.',
  );
  await point(page.getByRole('button', { name: /Signalé/ }));
  await wait(3000);
  await say(
    '6 / 8 · The 15-minute rule',
    'The rule is enforced by the server, not only by the button. A second report sent straight to the API is refused: `429 Too Many Requests`.',
  );
  await page.evaluate(
    (id) =>
      fetch(`/api/spots/${id}/live-reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: 'calme' }),
        credentials: 'include',
      }),
    SPOT_ID,
  );
  await wait(2000);
  await snap('429');
  await wait(4000);

  // 7 · Favourites
  log('favourite');
  await say(
    '7 / 8 · Favourites',
    '“Ajouter aux favoris” sends `PUT /api/me/favorites/9`. Sending it twice changes nothing.',
  );
  await click(page.getByRole('button', { name: 'Ajouter aux favoris' }));
  await wait(3500);
  await say(
    '7 / 8 · Favourites',
    'The favourite is a row in the `favorites` table: one pair (member, place), so it cannot be added twice.',
  );
  await showDb(Q.favorites, 6500);

  // 8 · Edit a review (Objective 4: update)
  log('review');
  await say(
    '8 / 8 · Editing a review',
    'Objective 4 added updating data. In “Mon espace”, the member’s reviews come from `GET /api/me/reviews`.',
    'tr',
  );
  await click(page.getByRole('link', { name: 'Mon espace' }));
  await page.waitForURL(/\/compte/);
  await wait(1200);
  await click(
    page.getByRole('navigation', { name: 'Espace membre' }).getByRole('link', { name: /avis/i }),
  );
  await page.getByRole('heading', { name: 'Mes avis' }).waitFor();
  await wait(2500);
  await say(
    '8 / 8 · Editing a review',
    '“Modifier” opens the same review form, already filled in. We change the comment.',
  );
  await click(page.getByRole('button', { name: /^Modifier/ }).first());
  const comment = page.locator('app-review-form textarea');
  await comment.waitFor();
  await comment.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await wait(700);
  await click(comment);
  await comment.fill('');
  await comment.pressSequentially(
    'Mon QG pour réviser : très bon Wi-Fi, et l’étage reste calme jusqu’à midi.',
    { delay: 28 },
  );
  await wait(600);
  await snap('edit');
  await say(
    '8 / 8 · Editing a review',
    '`PUT /api/reviews/:id` saves it. The API checks the data with Zod and that the review belongs to this member (otherwise 403).',
  );
  await click(page.getByRole('button', { name: 'Enregistrer les modifications' }));
  await wait(2000);
  await snap('saved');
  await wait(2000);
  await say(
    '8 / 8 · Editing a review',
    'In the database, the row is updated and `updated_at` records when. The site then shows “(modifié)”.',
  );
  await showDb(Q.reviews, 7500);
  await wait(1000);

  log('end');
  state.cursor.hidden = true;
  await card(END, 8500);
} catch (error) {
  console.error('FAILED at step:', state.step, error);
  await page.screenshot({ path: path.join(OUT, 'failure.png') });
} finally {
  const video = page.video();
  await context.close();
  await browser.close();
  if (video) {
    const src = await video.path();
    const dst = path.join(OUT, 'SpotFinder-demo-Group6.webm');
    fs.renameSync(src, dst);
    console.log('video:', dst, Math.round(fs.statSync(dst).size / 1024) + ' kB');
  }
}
