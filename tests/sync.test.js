const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeServer, session } = require('./helpers.js');

const OWNER = { id: 'me', email: 'sam@example.com', name: 'Sam' };
const A = '2026-01-01T10:00:00.000Z', B = '2026-01-02T10:00:00.000Z';

async function phone(server, now) {
  const app = load(['store.js', 'sync.js'], { Cloud: server, now });
  await app.Store.ready();
  await app.Store.set(app.Sync.OWNER_KEY, OWNER);
  return app;
}
const dates = app => app.Store.getSessions().map(s => s.date);

test('a phone sends what the server lacks and receives what it lacks', async () => {
  const server = fakeServer(), one = await phone(server), two = await phone(server);
  await one.Store.addSession(session(A)); await two.Store.addSession(session(B));
  assert.equal((await one.Sync.request()).state, 'ok');
  assert.equal((await two.Sync.request()).pulled, 1);
  await one.Sync.request();
  assert.deepEqual([dates(one), dates(two)], [[B, A], [B, A]]);
  await two.Store.clearSessions(); await two.Sync.request(); await one.Sync.request();
  assert.deepEqual([dates(one), dates(two)], [[], []]);
  await one.Sync.request(); await two.Sync.request();
  assert.deepEqual([dates(one), dates(two)], [[], []], 'cleared history does not come back');
});

test('the same backup imported on two phones makes no duplicate', async () => {
  const server = fakeServer(), one = await phone(server), two = await phone(server);
  one.Store.importDocs([session(A), session(B)]); two.Store.importDocs([session(A), session(B)]);
  for (const p of [one, two, one, two]) await p.Sync.request();
  assert.deepEqual([dates(one), dates(two), server.rows.size], [[B, A], [B, A], 2]);
});

test('a refused row blocks nothing and is reported', async () => {
  const server = fakeServer(), one = await phone(server);
  server.refuses = d => d.key === A;
  await one.Store.addSession(session(A)); await one.Store.addSession(session(B));
  const s = await one.Sync.request();
  assert.deepEqual([s.state, s.count, server.rows.size, dates(one).length], ['pending', 1, 1, 2]);
});

test('no login, other login or no network: nothing is erased or sent', async () => {
  const server = fakeServer(), one = await phone(server);
  await one.Store.addSession(session(A));
  const state = async () => (await one.Sync.request()).state;
  server.user = null; assert.equal(await state(), 'reconnect');
  server.user = { id: 'someone else' }; assert.equal(await state(), 'reconnect');
  server.cut = () => true; assert.equal(await state(), 'offline');
  assert.deepEqual([dates(one), server.rows.size], [[A], 0]);
});

test('a slow network moves forward each time: what arrived is kept', async () => {
  const server = fakeServer(), one = await phone(server), two = await phone(server);
  one.Store.importDocs(Array.from({ length: 120 }, (_, i) => session(new Date(Date.parse(A) + i * 86400000).toISOString())));
  await one.Sync.request();
  let calls = 0;
  server.cut = () => ++calls > 3; // login, list, first packet
  assert.equal((await two.Sync.request()).state, 'offline');
  assert.equal(dates(two).length, 50);
  server.cut = () => false;
  assert.deepEqual(await two.Sync.request().then(s => [s.state, s.pulled]), ['ok', 70]);
});

test('a run that ends after signing out writes nothing on the phone', async () => {
  const server = fakeServer(), one = await phone(server), two = await phone(server);
  await one.Store.addSession(session(A)); await one.Sync.request();
  const fetch = server.fetch;
  server.fetch = async (...a) => { const docs = await fetch(...a); two.Store.wipe(); await two.Store.remove(two.Sync.OWNER_KEY); return docs; };
  await two.Sync.request();
  assert.deepEqual([dates(two), two.Store.listDocs()], [[], []]);
});

test('one run at a time: calls made during a run share exactly one more run', async () => {
  const server = fakeServer(), one = await phone(server);
  const first = one.Sync.request();
  const others = [one.Sync.request(), one.Sync.request(), one.Sync.request()];
  await one.Store.addSession(session(A));
  await first;
  await Promise.all(others);
  assert.deepEqual([server.lists, server.rows.size], [2, 1]);
});

// Three phones, clocks up to 24 h off, networks that drop at any step.
test('2,000 random stories: nothing lost, nothing back from the dead, same history everywhere', async () => {
  let seed = 20261230;
  const rand = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const DAY = 86400000;
  for (let story = 0; story < 2000; story++) {
    let clock = Date.parse('2026-06-01T00:00:00.000Z');
    const server = fakeServer(), phones = [];
    for (let i = 0; i < 3; i++) { const drift = rand(2 * DAY) - DAY; phones.push(await phone(server, () => clock + drift)); }
    const latest = new Map(), expected = new Map(); // key -> date of the last decision, and whether it keeps the session
    const change = (p, keys, present, act) => {
      const before = keys.map(k => p.Store.readDoc('session', k).at);
      act();
      keys.forEach((k, i) => {
        const at = p.Store.readDoc('session', k).at, last = latest.get(k) || 0;
        // decided on a phone that knew the last version: it must win, whatever the clocks say
        if (before[i] === last) assert.ok(at > last, `story ${story}: decision older than what it replaces`);
        if (at > last) { latest.set(k, at); expected.set(k, present); }
      });
    };
    for (let n = 0; n < 12; n++) {
      clock += rand(3 * 3600000);
      const p = phones[rand(3)], what = rand(6);
      if (what < 2) { const key = new Date(clock + n).toISOString(); change(p, [key], true, () => p.Store.addSession(session(key))); }
      else if (what === 2) change(p, dates(p), false, () => p.Store.clearSessions());
      else if (what === 3) { const keys = [...expected.keys()].filter(k => !dates(p).includes(k)); change(p, keys, true, () => p.Store.importDocs(keys.map(k => session(k)))); }
      else { server.cut = () => rand(4) === 0; await p.Sync.request(); server.cut = () => false; }
    }
    for (const p of [...phones, ...phones]) assert.equal((await p.Sync.request()).state, 'ok');
    const want = [...expected].filter(([, present]) => present).map(([key]) => key).sort().reverse();
    for (const p of phones) assert.deepEqual(dates(p), want, `story ${story}`);
  }
});
