const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { read } = require('./helpers.js');

const html = read('index.html'), worker = read('service-worker.js');
const cached = eval(worker.match(/ASSET_NAMES = (\[.*?\]);/s)[1]);
const built = JSON.parse(read('package.json')).scripts.build.match(/cp -r (.*) www\//)[1].split(' ');

test('every file the page asks for works offline and is published', () => {
  const asked = [...html.matchAll(/(?:\ssrc|<link[^>]*\shref)="([^"]+)"/g), ...read('style.css').matchAll(/url\(['"]?(?!data:)([^'")]+)/g)].map(m => m[1]);
  assert.ok(asked.length > 10);
  assert.deepEqual(asked.filter(f => !cached.includes(f)), []);
  for (const f of [...cached, 'index.html', 'service-worker.js', '404.html', '_headers']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', f)), `${f} is missing`);
    assert.ok(built.includes(f.split('/')[0]), `${f} is not copied by "npm run build"`);
  }
  assert.ok(!cached.includes('index.html'), 'Cloudflare redirects /index.html: the page is cached as the root');
});

test('no script is written inside the page: the security policy would block it', () => {
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|\son\w+="/);
  assert.match(read('_headers'), /script-src 'self';/);
});

test('service worker: own files only, and never an error page', async () => {
  const on = {}, stored = [];
  const cache = { addAll: async list => stored.push(...list.map(r => r.cache)), put: async (req, res) => stored.push(await res.text()) };
  const self = { registration: { scope: 'https://app.test/' }, location: { origin: 'https://app.test' }, addEventListener: (name, f) => { on[name] = f; }, skipWaiting() { }, clients: { claim() { } } };
  let status = 200;
  new Function('self', 'caches', 'fetch', worker)(self, { open: async () => cache, match: async () => undefined }, async () => new Response('file', { status }));
  await new Promise(done => on.install({ waitUntil: p => p.then(done) }));
  assert.deepEqual([...new Set(stored)], ['reload'], 'a new version never takes files from the browser cache');
  stored.length = 0;
  const get = async url => { let answer = null; on.fetch({ request: { method: 'GET', url }, respondWith: p => { answer = p; } }); const res = await answer; await new Promise(setImmediate); return res; };
  assert.equal(await get('https://other.test/api'), null);
  status = 404; await get('https://app.test/missing.js');
  assert.deepEqual(stored, []);
  status = 200; await get('https://app.test/app.js');
  assert.deepEqual(stored, ['file']);
});

test('Android backups keep the history but never the login', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    // switching all backup off would lose the history of someone without an account
    assert.match(manifest, /android:allowBackup="true"/);
    // the login is the only thing the app keeps in the web view; the history is in the database
    const exclusion = /<exclude domain="root" path="app_webview\/"\s*\/>/g;
    for (const [attribute, name, sections] of [['dataExtractionRules', 'data_extraction_rules', 2], ['fullBackupContent', 'backup_rules', 1]]) {
        assert.match(manifest, new RegExp(`android:${attribute}="@xml/${name}"`));
        const rules = read(`android/app/src/main/res/xml/${name}.xml`);
        assert.equal((rules.match(exclusion) || []).length, sections, name);
        assert.doesNotMatch(rules, /domain="database"/);
    }
});

test('the notice at the old address points to the real new one', () => {
    assert.match(html, /href="https:\/\/muscletimer\.teambull31\.workers\.dev\/">Nouvelle adresse</);
});

test('motion: tabs and buttons react, and "reduce motion" is respected', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /\.tab-content\.active\s*\{[^}]*animation:\s*fadeIn/);
    assert.match(css, /button:not\(:disabled\):active\s*\{[^}]*scale:/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('buttons used mid-set are at least 44px', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    for (const name of ['adj-btn', 'add-set-btn', 'close-btn', 'set-remove', 'exo-remove-btn', 'muscle-chip']) {
        const rule = css.match(new RegExp(`^\\.${name}\\s*\\{[^}]*\\}`, 'm'))[0];
        assert.ok(Number(rule.match(/\bheight:\s*(\d+)px/)[1]) >= 44, name);
    }
});

test('end of rest vibrates in the browser, where vibration exists', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    assert.match(app, /if \(!NativeTimer\.available\) \{[^}]*navigator\.vibrate\?\.\(/);
});

test('grey text stays readable on every theme (WCAG 4.5:1)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    const lum = c => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
        const v = c[i] / 255;
        return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
    const backgrounds = [...css.matchAll(/--bg-(?:primary|secondary):\s*#([0-9a-f]{6})/g)]
        .map(m => [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)));
    for (const name of ['muted', 'secondary']) {
        const [r, g, b, a] = css.match(new RegExp(`--text-${name}:\\s*rgba\\(([^)]+)\\)`))[1].split(',').map(Number);
        for (const bg of backgrounds) {
            const text = [r, g, b].map((v, i) => a * v + (1 - a) * bg[i]);
            const ratio = (lum(text) + 0.05) / (lum(bg) + 0.05);
            assert.ok(ratio >= 4.5, `${name} on ${bg}: ${ratio.toFixed(2)}`);
        }
    }
});

test('motion: the chosen effort level pops', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /\.rpe-btn\.selected,\s*\.feeling-btn\.selected\s*\{[^}]*animation:\s*pop/);
    assert.match(css, /@keyframes pop\s*\{/);
});

test('motion: the icon of the tab just opened bounces', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /\.nav-tab\.active svg\s*\{[^}]*animation:\s*pop/);
});

test('the screen is held during the rest and released after it', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    assert.match(app, /wakeLock\?\.request\('screen'\)/);
    assert.equal(app.match(/^    releaseScreen\(\);/gm).length, 4); // cancel and finish, both timers
});

test('the back button closes the open window', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    assert.match(app, /history\.pushState\(\{ sheet: true \}/);
    assert.match(app, /addEventListener\('popstate'/);
});

test('Android back goes back in the app before leaving it', () => {
    const java = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/teambull/muscletimer/MainActivity.java'), 'utf8');
    assert.match(java, /OnBackPressedCallback/);
    assert.match(java, /canGoBack\(\)/);
});

test('motion: a personal record is celebrated', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    const session = fs.readFileSync(path.join(__dirname, '..', 'session.js'), 'utf8');
    assert.match(session, /showToast\(prMsg, 'record'\)/);
    assert.match(css, /\.toast-record\.show\s*\{[^}]*animation:\s*pop/);
});

test('a removed set or exercise can be brought back', () => {
    const session = fs.readFileSync(path.join(__dirname, '..', 'session.js'), 'utf8');
    assert.equal(session.match(/offerUndo\('/g).length, 2);
});

test('the exercise list does not touch the buttons under it', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /^\.exercise-list\s*\{[^}]*margin-bottom:\s*12px/m);
});

test('motion: only a newly added exercise card animates', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.doesNotMatch(css.match(/^\.exercise-card\s*\{[^}]*\}/m)[0], /animation/);
    assert.match(css, /\.exercise-card\.enter\s*\{[^}]*animation:\s*fadeIn/);
});

test('a short message fits on one line', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css.match(/^\.toast\s*\{[^}]*\}/m)[0], /width:\s*max-content/);
});

test('the set fields open a number pad', () => {
    const session = fs.readFileSync(path.join(__dirname, '..', 'session.js'), 'utf8');
    assert.match(session, /wInput\.inputMode = 'decimal'/);
    assert.match(session, /rInput\.inputMode = 'numeric'/);
});

test('motion: the start button signals that it is ready', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /\.start-btn:not\(:disabled\)\s*\{[^}]*animation:\s*pop/);
});

test('on a wide screen the settings button stays beside the app column', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /right:\s*max\(16px, calc\(50% - 199px\)\)/);
});

test('keyboard users see which button has the focus', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.match(css, /button:focus-visible[^{]*\{[^}]*outline:\s*2px solid var\(--accent\)/);
});

test('motion timing: quick feedback, windows in 300 ms, nothing over half a second', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    assert.doesNotMatch(css, /transition:\s*all \.(2|25|3)s/);
    assert.equal(css.match(/transition:\s*transform \.3s cubic-bezier\(\.2, 0, 0, 1\)/g).length, 2);
    assert.doesNotMatch(css, /animation:\s*bounceIn \.[6-9]s/);
});
