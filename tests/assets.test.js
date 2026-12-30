const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { read } = require('./helpers.js');

const html = read('index.html'), worker = read('service-worker.js');
const cached = eval(worker.match(/ASSET_NAMES = (\[.*?\]);/s)[1]);
const css = read('style.css');
const code = ['app.js', 'session.js', 'progress.js', 'icons.js'].map(read).join('\n');
const built = JSON.parse(read('package.json')).scripts.build.match(/cp -r (.*) www\//)[1].split(' ');

test('every file the page asks for works offline and is published', () => {
  const asked = [...html.matchAll(/(?:\ssrc|<link[^>]*\shref)="([^"]+)"/g), ...css.matchAll(/url\(['"]?(?!data:)([^'")]+)/g)].map(m => m[1]);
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

// Declarations of every rule that names exactly this selector
const rules = selector => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(m => m[1].split(',').some(s => s.trim() === selector)).map(m => m[2]).join(' ');

test('motion: tabs and buttons react, and "reduce motion" is respected', () => {
    assert.match(rules('.tab-content.active'), /animation:\s*enter/);
    assert.match(rules('button:not(:disabled):active'), /scale:\s*var\(--press\)/);
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/)[0];
    assert.match(reduced, /--press: 1/);
    assert.match(reduced, /transition-property: opacity, color, background-color, border-color, visibility !important; animation: none !important/);
});

test('buttons used mid-set are at least 44px', () => {
    for (const name of ['adj-btn', 'start-btn', 'add-set-btn', 'close-btn', 'gear-btn', 'set-remove', 'exo-info-btn', 'exo-remove-btn', 'muscle-chip', 'pos-btn', 'export-btn', 'free-start-btn', 'toast-action']) {
        const sizes = [...rules('.' + name).matchAll(/(?:^|[\s;])(?:min-)?height:\s*(\d+)px/g)].map(m => Number(m[1]));
        assert.ok(Math.max(...sizes) >= 44, `${name}: ${sizes}`);
    }
});

test('text fields are at least 16px: below that, an iPhone zooms the page', () => {
    for (const name of ['search-input', 'custom-select', 'set-input', 'free-time-input', 'session-notes-textarea']) {
        const sizes = [...rules('.' + name).matchAll(/font-size:\s*([\d.]+)rem/g)].map(m => Number(m[1]));
        assert.ok(sizes.length && Math.min(...sizes) >= 1, name);
    }
});

test('end of rest vibrates in the browser, where vibration exists', () => {
    assert.match(read('app.js'), /if \(!NativeTimer\.available\) \{[^}]*navigator\.vibrate\?\.\(/);
});

test('grey text stays readable on every theme (WCAG 4.5:1)', () => {
    const lum = c => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
        const v = c[i] / 255;
        return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
    const colors = name => [...css.matchAll(new RegExp(`--${name}:\\s*#([0-9a-f]{6})`, 'g'))]
        .map(m => [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)));
    const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const dark = colors('bg-primary'), cards = colors('bg-secondary'), accents = colors('accent');
    assert.equal(accents.length, 5);
    for (const name of ['muted', 'secondary']) {
        const [r, g, b, a] = css.match(new RegExp(`--text-${name}:\\s*rgba\\(([^)]+)\\)`))[1].split(',').map(Number);
        for (const bg of [...dark, ...cards]) {
            const ratio = contrast([r, g, b].map((v, i) => a * v + (1 - a) * bg[i]), bg);
            assert.ok(ratio >= 4.5, `${name} on ${bg}: ${ratio.toFixed(2)}`);
        }
    }
    accents.forEach((accent, i) => {
        const tint = cards[i].map((v, c) => v + (accent[c] - v) * 0.17); // --tint, behind accent text
        assert.ok(contrast(accent, tint) >= 4.5, `accent ${accent} on its tint`);
        assert.ok(contrast(accent, colors('on-accent')[0]) >= 4.5, `text on the accent ${accent}`);
    });
});

test('every icon asked for is in the page', () => {
    const asked = new Set([...(html + code).matchAll(/#i-([a-z]+)"/g), ...code.matchAll(/\bicon\('([a-z]+)'\)/g)].map(m => m[1]));
    assert.ok(asked.size > 15);
    for (const name of asked) assert.match(html, new RegExp(`<symbol id="i-${name}"`));
});

test('a button that only holds an icon says what it does', () => {
    for (const [button] of html.matchAll(/<button[^>]*>\s*<svg[^>]*><use[^>]*><\/svg>\s*<\/button>/g)) assert.match(button, /aria-label="/);
});

test('messages are read aloud: the place that receives them is there from the start', () => {
    assert.match(html, /id="toasts" role="status"/);
});

test('the screen is held during the rest and released after it', () => {
    const app = read('app.js');
    assert.match(app, /wakeLock\?\.request\('screen'\)/);
    assert.equal(app.match(/^    releaseScreen\(\);/gm).length, 4); // cancel and finish, both timers
});

test('the end of a rest does not erase the one just started', () => {
    const app = read('app.js');
    assert.match(app, /setTimeout\(\(\) => \{\s*if \(isRunning\) return;/);
    assert.match(app, /setTimeout\(\(\) => \{\s*if \(freeTimerRunning\) return;/);
});

test('the back button closes the open window', () => {
    const app = read('app.js');
    assert.match(app, /history\.pushState\(\{ sheet: true \}/);
    assert.match(app, /addEventListener\('popstate'/);
});

test('Android back goes back in the app before leaving it', () => {
    const java = read('android/app/src/main/java/com/teambull/muscletimer/MainActivity.java');
    assert.match(java, /OnBackPressedCallback/);
    assert.match(java, /canGoBack\(\)/);
});

test('motion: a personal record is celebrated', () => {
    assert.match(read('session.js'), /showToast\(prMsg, 'record'\)/);
    assert.match(rules('.toast-record.show .icon'), /animation:\s*cheer/);
});

test('a removed set, a removed exercise or a replaced session can be brought back', () => {
    assert.equal(read('session.js').match(/offerUndo\('/g).length, 3);
});

test('motion: only a newly added exercise card animates', () => {
    assert.doesNotMatch(rules('.exercise-card'), /animation/);
    assert.match(rules('.exercise-card.enter'), /animation:\s*enter/);
});

test('a short message fits on one line', () => {
    assert.match(rules('.toast'), /width:\s*max-content/);
});

test('the set fields open a number pad', () => {
    assert.match(read('session.js'), /wInput\.inputMode = 'decimal'/);
    assert.match(read('session.js'), /rInput\.inputMode = 'numeric'/);
});

test('keyboard users see which button has the focus', () => {
    assert.match(rules('button:focus-visible'), /outline:\s*2px solid var\(--accent\)/);
});

test('a closed window is out of reach of the keyboard', () => {
    assert.match(rules('.modal-overlay'), /visibility:\s*hidden/);
    assert.match(rules('.modal-overlay.open'), /visibility:\s*visible/);
});

test('motion timing: quick feedback, windows under half a second, nothing that turns forever', () => {
    assert.doesNotMatch(css, /transition:\s*all/);
    for (const [, time] of rules('button').matchAll(/\s(\.\d+)s/g)) assert.ok(Number(time) <= 0.16, `button ${time}s`);
    for (const [, time] of (rules('.modal-sheet') + rules('.modal-overlay.open .modal-sheet')).matchAll(/\s(\.\d+)s/g)) assert.ok(Number(time) <= 0.5, `window ${time}s`);
    assert.deepEqual([...css.matchAll(/([^\n{}]+)\{[^{}]*infinite/g)].map(m => m[1].trim()), ['.timer-container.last .timer-display']); // the last three seconds
});
